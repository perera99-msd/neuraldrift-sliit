"""Deterministic Python/Pandas/NumPy/SciPy statistical analytics engine for Zentio ERP."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
from typing import Any, Optional

import numpy as np
import pandas as pd
from scipy.stats import zscore
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

try:
    from project.config import get_settings
    from project.erp.models import (
        Employee,
        GRNLine,
        GoodsReceivedNote,
        Item,
        MovementType,
        POLine,
        PurchaseOrder,
        PurchaseOrderStatus,
        Sale,
        SaleLine,
        StockMovement,
        Supplier,
    )
except ImportError:  # pragma: no cover
    from config import get_settings
    from erp.models import (
        Employee,
        GRNLine,
        GoodsReceivedNote,
        Item,
        MovementType,
        POLine,
        PurchaseOrder,
        PurchaseOrderStatus,
        Sale,
        SaleLine,
        StockMovement,
        Supplier,
    )

OPEN_PO_STATUSES = (
    PurchaseOrderStatus.DRAFT,
    PurchaseOrderStatus.PENDING_APPROVAL,
    PurchaseOrderStatus.APPROVED,
    PurchaseOrderStatus.PARTIALLY_RECEIVED,
)


def _as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


async def _sales_window_bounds(
    session: AsyncSession, tenant_id: str, days: int
) -> tuple[datetime, datetime]:
    """Anchor trailing windows to the latest non-voided sale so metrics stay reproducible."""
    max_ts = (
        await session.execute(
            select(func.max(Sale.timestamp)).where(
                Sale.tenant_id == tenant_id,
                Sale.is_voided.is_(False),
            )
        )
    ).scalar_one_or_none()
    ref_end = _as_utc(max_ts) if max_ts is not None else datetime.now(timezone.utc)
    return ref_end - timedelta(days=days), ref_end


async def compute_sales_velocity(
    session: AsyncSession,
    tenant_id: str,
    sku: Optional[str] = None,
    days: int = 30,
) -> list[dict[str, Any]]:
    """Compute sales velocity, days of cover, open PO qty, lead time, and reorder qty."""
    item_stmt = select(Item).where(Item.tenant_id == tenant_id).order_by(Item.id)
    if sku is not None:
        item_stmt = item_stmt.where(Item.sku == sku)
    items = (await session.execute(item_stmt)).scalars().all()
    if not items:
        return []

    item_ids = [item.id for item in items]
    window_start, window_end = await _sales_window_bounds(session, tenant_id, days)

    sales_rows = (
        await session.execute(
            select(SaleLine.item_id, SaleLine.quantity)
            .join(Sale, Sale.id == SaleLine.sale_id)
            .where(
                Sale.tenant_id == tenant_id,
                Sale.is_voided.is_(False),
                Sale.timestamp >= window_start,
                Sale.timestamp <= window_end,
                SaleLine.item_id.in_(item_ids),
            )
        )
    ).all()

    if sales_rows:
        sales_df = pd.DataFrame(sales_rows, columns=["item_id", "quantity"])
        sold_by_item = sales_df.groupby("item_id")["quantity"].sum().to_dict()
    else:
        sold_by_item = {}

    open_po_rows = (
        await session.execute(
            select(POLine.item_id, POLine.ordered_qty)
            .join(PurchaseOrder, PurchaseOrder.id == POLine.po_id)
            .where(
                PurchaseOrder.tenant_id == tenant_id,
                PurchaseOrder.status.in_(OPEN_PO_STATUSES),
                POLine.item_id.in_(item_ids),
            )
        )
    ).all()

    if open_po_rows:
        open_po_df = pd.DataFrame(open_po_rows, columns=["item_id", "ordered_qty"])
        open_po_by_item = open_po_df.groupby("item_id")["ordered_qty"].sum().to_dict()
    else:
        open_po_by_item = {}

    sup_rows = (
        await session.execute(
            select(
                POLine.item_id,
                Supplier.id,
                Supplier.name,
                Supplier.avg_lead_time_days,
                PurchaseOrder.created_at,
            )
            .join(PurchaseOrder, PurchaseOrder.id == POLine.po_id)
            .join(Supplier, Supplier.id == PurchaseOrder.supplier_id)
            .where(
                PurchaseOrder.tenant_id == tenant_id,
                POLine.item_id.in_(item_ids),
            )
            .order_by(PurchaseOrder.created_at.desc())
        )
    ).all()

    supplier_by_item: dict[int, tuple[int, str, float]] = {}
    for item_id, sup_id, sup_name, lead_days, _created in sup_rows:
        if item_id not in supplier_by_item:
            supplier_by_item[item_id] = (int(sup_id), str(sup_name), float(lead_days))

    results: list[dict[str, Any]] = []
    for item in items:
        units_sold = int(sold_by_item.get(item.id, 0))
        velocity = round(float(np.divide(units_sold, float(days))), 2)
        days_of_cover = round(item.stock_qty / velocity, 2) if velocity > 0 else None
        open_po_qty = int(open_po_by_item.get(item.id, 0))
        sup_id, sup_name, lead_time = supplier_by_item.get(item.id, (None, None, 5.0))
        target_qty = int(math.ceil(velocity * (lead_time + 7.0))) + item.safety_stock
        recommended_reorder_qty = max(0, target_qty - item.stock_qty - open_po_qty)

        results.append(
            {
                "item_id": item.id,
                "sku": item.sku,
                "name": item.name,
                "category": item.category,
                "window_days": days,
                "units_sold": units_sold,
                "avg_daily_velocity": velocity,
                "stock_qty": item.stock_qty,
                "reorder_point": item.reorder_point,
                "safety_stock": item.safety_stock,
                "days_of_cover": days_of_cover,
                "open_po_qty": open_po_qty,
                "supplier_id": sup_id,
                "supplier_name": sup_name,
                "avg_lead_time_days": lead_time,
                "recommended_reorder_qty": recommended_reorder_qty,
                "below_reorder_point": item.stock_qty <= item.reorder_point,
            }
        )
    return results


async def detect_slow_movers(
    session: AsyncSession,
    tenant_id: str,
    days: int = 30,
    max_units_sold: int = 2,
) -> list[dict[str, Any]]:
    """Identify high-stock SKUs with minimal or zero sales across the lookback window."""
    items = (
        await session.execute(select(Item).where(Item.tenant_id == tenant_id).order_by(Item.id))
    ).scalars().all()
    if not items:
        return []

    window_start, window_end = await _sales_window_bounds(session, tenant_id, days)
    sales_rows = (
        await session.execute(
            select(SaleLine.item_id, SaleLine.quantity)
            .join(Sale, Sale.id == SaleLine.sale_id)
            .where(
                Sale.tenant_id == tenant_id,
                Sale.is_voided.is_(False),
                Sale.timestamp >= window_start,
                Sale.timestamp <= window_end,
            )
        )
    ).all()

    sold_map = (
        pd.DataFrame(sales_rows, columns=["item_id", "quantity"])
        .groupby("item_id")["quantity"]
        .sum()
        .to_dict()
        if sales_rows
        else {}
    )

    records = []
    for item in items:
        sold = int(sold_map.get(item.id, 0))
        if item.stock_qty > item.reorder_point and sold <= max_units_sold:
            records.append(
                {
                    "item_id": item.id,
                    "sku": item.sku,
                    "name": item.name,
                    "category": item.category,
                    "stock_qty": item.stock_qty,
                    "reorder_point": item.reorder_point,
                    "units_sold": sold,
                    "window_days": days,
                    "inventory_value_at_cost": round(item.stock_qty * item.unit_cost, 2),
                }
            )

    if not records:
        return []
    df = pd.DataFrame(records).sort_values(by=["stock_qty", "sku"], ascending=[False, True])
    return df.to_dict(orient="records")


async def analyze_supplier_performance(
    session: AsyncSession,
    tenant_id: str,
) -> list[dict[str, Any]]:
    """Rank suppliers by reliability and promised vs actual PO-to-GRN lead times."""
    suppliers = (
        await session.execute(
            select(Supplier).where(Supplier.tenant_id == tenant_id).order_by(Supplier.id)
        )
    ).scalars().all()
    if not suppliers:
        return []

    delivery_rows = (
        await session.execute(
            select(
                PurchaseOrder.supplier_id,
                PurchaseOrder.id,
                PurchaseOrder.created_at,
                GoodsReceivedNote.received_at,
            )
            .join(GoodsReceivedNote, GoodsReceivedNote.po_id == PurchaseOrder.id)
            .where(PurchaseOrder.tenant_id == tenant_id)
        )
    ).all()

    actual_days_by_sup: dict[int, tuple[int, float]] = {}
    if delivery_rows:
        df = pd.DataFrame(
            [
                {
                    "supplier_id": sup_id,
                    "po_id": po_id,
                    "actual_days": (_as_utc(rec_at) - _as_utc(cr_at)).total_seconds() / 86400.0,
                }
                for sup_id, po_id, cr_at, rec_at in delivery_rows
            ]
        )
        grouped = df.groupby("supplier_id").agg(
            grn_count=("po_id", "count"),
            actual_avg_days=("actual_days", "mean"),
        )
        for sup_id, row in grouped.iterrows():
            actual_days_by_sup[int(sup_id)] = (int(row["grn_count"]), round(float(row["actual_avg_days"]), 2))

    results = []
    for sup in suppliers:
        grn_count, actual_avg = actual_days_by_sup.get(sup.id, (0, None))
        is_late_or_unreliable = bool(sup.reliability_score < 0.60 or sup.avg_lead_time_days >= 10.0)
        variance_days = (
            round(actual_avg - sup.avg_lead_time_days, 2) if actual_avg is not None else None
        )
        results.append(
            {
                "supplier_id": sup.id,
                "supplier_name": sup.name,
                "avg_lead_time_days": sup.avg_lead_time_days,
                "actual_avg_lead_time_days": actual_avg,
                "lead_time_variance_days": variance_days,
                "reliability_score": sup.reliability_score,
                "grn_count": grn_count,
                "is_late_or_unreliable": is_late_or_unreliable,
            }
        )

    results.sort(key=lambda r: (not r["is_late_or_unreliable"], r["reliability_score"], -r["avg_lead_time_days"]))
    return results


async def detect_stock_anomalies(
    session: AsyncSession,
    tenant_id: str,
    z_threshold: float = 2.0,
) -> list[dict[str, Any]]:
    """Detect statistical z-score outliers and off-hours (00:00-05:00 UTC) negative adjustments."""
    rows = (
        await session.execute(
            select(
                StockMovement.id,
                StockMovement.item_id,
                Item.sku,
                Item.name,
                Item.unit_cost,
                StockMovement.qty_change,
                StockMovement.timestamp,
                StockMovement.actor_id,
                Employee.username,
                StockMovement.reason_code,
            )
            .join(Item, Item.id == StockMovement.item_id)
            .join(Employee, Employee.id == StockMovement.actor_id)
            .where(
                StockMovement.tenant_id == tenant_id,
                StockMovement.movement_type == MovementType.ADJUSTMENT,
            )
            .order_by(StockMovement.timestamp.asc())
        )
    ).all()

    if not rows:
        return []

    df = pd.DataFrame(
        [
            {
                "movement_id": r[0],
                "item_id": r[1],
                "sku": r[2],
                "item_name": r[3],
                "unit_cost": float(r[4]),
                "qty_change": int(r[5]),
                "timestamp": _as_utc(r[6]),
                "actor_id": int(r[7]),
                "actor_username": str(r[8]),
                "reason_code": str(r[9]),
            }
            for r in rows
        ]
    )

    qty_arr = df["qty_change"].to_numpy(dtype=float)
    if len(qty_arr) >= 2 and float(np.std(qty_arr)) > 0.0:
        z_vals = np.nan_to_num(zscore(qty_arr), nan=0.0)
    else:
        z_vals = np.zeros(len(qty_arr), dtype=float)
    df["z_score"] = np.round(z_vals, 3)

    anomalies: list[dict[str, Any]] = []
    for row in df.to_dict(orient="records"):
        ts: datetime = row["timestamp"]
        is_stat_outlier = abs(float(row["z_score"])) >= z_threshold
        is_off_hours_neg = (0 <= ts.hour < 5) and (int(row["qty_change"]) < 0)
        if not (is_stat_outlier or is_off_hours_neg):
            continue

        value_impact = round(abs(int(row["qty_change"])) * float(row["unit_cost"]), 2)
        anomalies.append(
            {
                "movement_id": int(row["movement_id"]),
                "item_id": int(row["item_id"]),
                "sku": row["sku"],
                "item_name": row["item_name"],
                "qty_change": int(row["qty_change"]),
                "estimated_value_impact": value_impact,
                "actor_id": int(row["actor_id"]),
                "actor_username": row["actor_username"],
                "timestamp": ts.isoformat(),
                "reason_code": row["reason_code"],
                "z_score": float(row["z_score"]),
                "is_statistical_outlier": is_stat_outlier,
                "is_off_hours_negative": is_off_hours_neg,
                "insight_summary": (
                    f"Stock adjustment of {row['qty_change']} units on {row['sku']} at "
                    f"{ts.strftime('%H:%M UTC')} (reason: {row['reason_code']}, z={row['z_score']}) "
                    "warrants Manager review and physical inventory reconciliation."
                ),
            }
        )

    anomalies.sort(key=lambda a: (not a["is_off_hours_negative"], -abs(a["z_score"]), a["timestamp"]))
    return anomalies


async def detect_pos_anomalies(
    session: AsyncSession,
    tenant_id: str,
) -> dict[str, Any]:
    """Detect off-policy POS discounts (>10%) and cashiers with elevated void counts."""
    max_discount = get_settings().DISCOUNT_POLICY_MAX_PCT
    rows = (
        await session.execute(
            select(
                Sale.id,
                Sale.cashier_id,
                Employee.username,
                Sale.timestamp,
                Sale.subtotal,
                Sale.discount_pct,
                Sale.total_amount,
                Sale.is_voided,
            )
            .join(Employee, Employee.id == Sale.cashier_id)
            .where(Sale.tenant_id == tenant_id)
            .order_by(Sale.id.asc())
        )
    ).all()

    if not rows:
        return {
            "off_policy_discounts": [],
            "voided_sales": [],
            "elevated_void_cashiers": [],
            "summary": {"off_policy_discount_count": 0, "voided_sale_count": 0},
        }

    df = pd.DataFrame(
        [
            {
                "sale_id": int(r[0]),
                "cashier_id": int(r[1]),
                "cashier_username": str(r[2]),
                "timestamp": _as_utc(r[3]).isoformat(),
                "subtotal": float(r[4]),
                "discount_pct": float(r[5]),
                "total_amount": float(r[6]),
                "is_voided": bool(r[7]),
            }
            for r in rows
        ]
    )

    off_disc_df = df[df["discount_pct"] > max_discount]
    void_df = df[df["is_voided"]]

    elevated_void_cashiers: list[dict[str, Any]] = []
    if not void_df.empty:
        total_by_cashier = df.groupby("cashier_id")["sale_id"].count().to_dict()
        for (cashier_id, cashier_username), grp in void_df.groupby(["cashier_id", "cashier_username"]):
            void_count = int(len(grp))
            total_sales = int(total_by_cashier.get(cashier_id, void_count))
            void_rate_pct = round((void_count / total_sales) * 100.0, 2) if total_sales else 0.0
            if void_count >= 3 or void_rate_pct >= 5.0:
                elevated_void_cashiers.append(
                    {
                        "cashier_id": int(cashier_id),
                        "cashier_username": str(cashier_username),
                        "void_count": void_count,
                        "total_sales": total_sales,
                        "void_rate_pct": void_rate_pct,
                        "sale_ids": [int(sid) for sid in grp["sale_id"].tolist()],
                    }
                )

    return {
        "off_policy_discounts": off_disc_df.to_dict(orient="records"),
        "voided_sales": void_df.to_dict(orient="records"),
        "elevated_void_cashiers": elevated_void_cashiers,
        "summary": {
            "off_policy_discount_count": int(len(off_disc_df)),
            "voided_sale_count": int(len(void_df)),
            "policy_max_discount_pct": max_discount,
        },
    }


async def analyze_po_grn_variances(
    session: AsyncSession,
    tenant_id: str,
) -> list[dict[str, Any]]:
    """Compare PO ordered quantities against cumulative GRN received/accepted quantities."""
    tolerance_pct = get_settings().GRN_OVER_RECEIPT_TOLERANCE_PCT

    po_rows = (
        await session.execute(
            select(
                PurchaseOrder.id,
                PurchaseOrder.status,
                Supplier.name,
                POLine.item_id,
                Item.sku,
                POLine.ordered_qty,
            )
            .join(POLine, POLine.po_id == PurchaseOrder.id)
            .join(Supplier, Supplier.id == PurchaseOrder.supplier_id)
            .join(Item, Item.id == POLine.item_id)
            .where(PurchaseOrder.tenant_id == tenant_id)
            .order_by(PurchaseOrder.id.asc())
        )
    ).all()
    if not po_rows:
        return []

    po_df = (
        pd.DataFrame(
            [
                {
                    "po_id": int(r[0]),
                    "po_status": r[1].value if hasattr(r[1], "value") else str(r[1]),
                    "supplier_name": str(r[2]),
                    "item_id": int(r[3]),
                    "sku": str(r[4]),
                    "ordered_qty": int(r[5]),
                }
                for r in po_rows
            ]
        )
        .groupby(["po_id", "po_status", "supplier_name", "item_id", "sku"], as_index=False)["ordered_qty"]
        .sum()
    )

    grn_rows = (
        await session.execute(
            select(
                GoodsReceivedNote.po_id,
                GRNLine.item_id,
                GRNLine.received_qty,
                GRNLine.accepted_qty,
                GRNLine.rejected_qty,
            )
            .join(GRNLine, GRNLine.grn_id == GoodsReceivedNote.id)
            .where(GoodsReceivedNote.tenant_id == tenant_id)
        )
    ).all()

    if grn_rows:
        grn_df = (
            pd.DataFrame(
                grn_rows,
                columns=["po_id", "item_id", "received_qty", "accepted_qty", "rejected_qty"],
            )
            .groupby(["po_id", "item_id"], as_index=False)
            .sum()
        )
        merged = po_df.merge(grn_df, on=["po_id", "item_id"], how="left").fillna(
            {"received_qty": 0, "accepted_qty": 0, "rejected_qty": 0}
        )
    else:
        merged = po_df.copy()
        merged["received_qty"] = 0
        merged["accepted_qty"] = 0
        merged["rejected_qty"] = 0

    results: list[dict[str, Any]] = []
    for row in merged.to_dict(orient="records"):
        ordered = int(row["ordered_qty"])
        received = int(row["received_qty"])
        accepted = int(row["accepted_qty"])
        rejected = int(row["rejected_qty"])
        variance_pct = round(((received - ordered) / ordered) * 100.0, 2) if ordered > 0 else 0.0
        results.append(
            {
                "po_id": int(row["po_id"]),
                "po_status": row["po_status"],
                "supplier_name": row["supplier_name"],
                "item_id": int(row["item_id"]),
                "sku": row["sku"],
                "ordered_qty": ordered,
                "received_qty": received,
                "accepted_qty": accepted,
                "rejected_qty": rejected,
                "variance_pct": variance_pct,
                "is_over_receipt": received > ordered,
                "exceeds_tolerance": variance_pct > tolerance_pct,
            }
        )
    return results
