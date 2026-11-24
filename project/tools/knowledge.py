"""Rank-BM25 Knowledge Base Retriever over `project/kb_docs/*.md`."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
import re
from typing import Any, Optional

from rank_bm25 import BM25Okapi

DEFAULT_KB_DIR = Path(__file__).resolve().parents[1] / "kb_docs"

_TOKEN_RE = re.compile(r"[a-z0-9_]+")
_HYPHEN_RE = re.compile(r"\b([a-z0-9]+)-([a-z0-9]+)\b")
_HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*$", re.MULTILINE)

_STOPWORDS: frozenset[str] = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "did",
        "do",
        "does",
        "for",
        "from",
        "how",
        "i",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "me",
        "my",
        "of",
        "on",
        "or",
        "our",
        "should",
        "so",
        "t",
        "that",
        "the",
        "their",
        "then",
        "this",
        "to",
        "was",
        "we",
        "were",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "with",
        "you",
        "your",
    }
)


def tokenize_kb_text(text: str) -> list[str]:
    """Normalize text into lowercase alphanumeric BM25 tokens with hyphen & plural expansion."""
    lowered = text.lower()
    compound_tokens = [f"{m.group(1)}_{m.group(2)}" for m in _HYPHEN_RE.finditer(lowered)]
    raw_tokens = _TOKEN_RE.findall(lowered)

    tokens: list[str] = []
    for tok in raw_tokens + compound_tokens:
        if tok in _STOPWORDS:
            continue
        tokens.append(tok)
        if len(tok) > 4 and tok.endswith("s") and not tok.endswith("ss"):
            singular = tok[:-1]
            if singular not in _STOPWORDS:
                tokens.append(singular)
    return tokens


def _slugify(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return slug[:64] or "section"


@dataclass(frozen=True)
class KBChunk:
    """One Markdown section chunk indexed for Rank-BM25 retrieval."""

    chunk_id: str
    source_file: str
    section_title: str
    content: str
    tokens: list[str]


class KnowledgeBaseRetriever:
    """Rank-BM25 retriever indexing Markdown documentation under `project/kb_docs/`."""

    def __init__(self, kb_dir: Optional[Path] = None) -> None:
        self.kb_dir = Path(kb_dir) if kb_dir is not None else DEFAULT_KB_DIR
        self.chunks: list[KBChunk] = self._load_and_chunk()
        corpus = [chunk.tokens or ["empty"] for chunk in self.chunks]
        self._bm25: Optional[BM25Okapi] = BM25Okapi(corpus) if corpus else None

    def _load_and_chunk(self) -> list[KBChunk]:
        if not self.kb_dir.exists():
            return []

        chunks: list[KBChunk] = []
        for md_path in sorted(self.kb_dir.glob("*.md")):
            raw_text = md_path.read_text(encoding="utf-8").strip()
            if not raw_text:
                continue
            chunks.extend(self._split_markdown(md_path.name, raw_text))
        return chunks

    def _split_markdown(self, source_file: str, text: str) -> list[KBChunk]:
        matches = list(_HEADING_RE.finditer(text))
        if not matches:
            tokens = tokenize_kb_text(text)
            return [
                KBChunk(
                    chunk_id=f"{source_file}#root",
                    source_file=source_file,
                    section_title=source_file,
                    content=text,
                    tokens=tokens,
                )
            ]

        file_chunks: list[KBChunk] = []
        doc_title = source_file
        current_h2 = ""
        seen_ids: dict[str, int] = {}

        for idx, match in enumerate(matches):
            level = len(match.group(1))
            heading_text = match.group(2).strip()
            start_pos = match.start()
            end_pos = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
            section_body = text[start_pos:end_pos].strip()

            if level == 1:
                doc_title = heading_text
                body_without_h1 = text[match.end() : end_pos].strip()
                if not body_without_h1:
                    continue
                section_title = doc_title
            elif level == 2:
                current_h2 = heading_text
                section_title = heading_text
            else:
                section_title = f"{current_h2} — {heading_text}" if current_h2 else heading_text

            base_slug = _slugify(heading_text)
            count = seen_ids.get(base_slug, 0)
            seen_ids[base_slug] = count + 1
            suffix = f"-{count + 1}" if count > 0 else ""
            chunk_id = f"{source_file}#{base_slug}{suffix}"

            searchable_text = f"{doc_title}\n{section_title}\n{section_body}"
            tokens = tokenize_kb_text(searchable_text)
            file_chunks.append(
                KBChunk(
                    chunk_id=chunk_id,
                    source_file=source_file,
                    section_title=section_title,
                    content=section_body,
                    tokens=tokens,
                )
            )
        return file_chunks

    def _keyword_fallback_score(self, chunk: KBChunk, query_tokens: list[str], raw_query: str) -> float:
        if not query_tokens:
            return 0.0
        chunk_token_set = set(chunk.tokens)
        q_unique = set(query_tokens)
        overlap = len(q_unique & chunk_token_set)
        score = overlap / len(q_unique)
        title_lower = chunk.section_title.lower()
        content_lower = chunk.content.lower()
        for tok in q_unique:
            if tok in title_lower:
                score += 0.25
            elif tok in content_lower:
                score += 0.1
        if raw_query.strip().lower() in content_lower:
            score += 0.5
        return score

    def search(
        self,
        query: str,
        top_k: int = 3,
        min_score: float = 0.1,
    ) -> list[dict[str, Any]]:
        """Return top-k relevant Markdown chunks ranked by BM25Okapi with keyword fallback."""
        if not query or not query.strip() or not self.chunks or self._bm25 is None:
            return []

        query_tokens = tokenize_kb_text(query)
        if not query_tokens:
            query_tokens = _TOKEN_RE.findall(query.lower())
        if not query_tokens:
            return []

        raw_scores = self._bm25.get_scores(query_tokens)
        scored: list[tuple[float, KBChunk]] = []
        for idx, chunk in enumerate(self.chunks):
            bm25_score = float(raw_scores[idx])
            title_bonus = 0.35 * sum(
                1 for tok in set(query_tokens) if tok in chunk.section_title.lower()
            )
            total_score = bm25_score + title_bonus if bm25_score > 0 else 0.0
            if total_score >= min_score:
                scored.append((total_score, chunk))

        # Deterministic keyword overlap fallback when BM25 scores are <= 0
        if not scored:
            for chunk in self.chunks:
                fb_score = self._keyword_fallback_score(chunk, query_tokens, query)
                if fb_score >= min_score:
                    scored.append((fb_score, chunk))

        scored.sort(key=lambda pair: (-pair[0], pair[1].chunk_id))
        results: list[dict[str, Any]] = []
        for score, chunk in scored[: max(1, top_k)]:
            results.append(
                {
                    "id": chunk.chunk_id,
                    "chunk_id": chunk.chunk_id,
                    "source_file": chunk.source_file,
                    "section_title": chunk.section_title,
                    "score": round(score, 4),
                    "snippet": chunk.content[:700],
                    "content": chunk.content,
                }
            )
        return results


@lru_cache(maxsize=1)
def get_kb_retriever() -> KnowledgeBaseRetriever:
    """Return a cached singleton `KnowledgeBaseRetriever` for `project/kb_docs/`."""
    return KnowledgeBaseRetriever()
