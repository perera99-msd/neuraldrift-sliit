"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web";
import supportAgentAnimation from "@/assets/support-agent-bot.json";

interface SupportAgentLauncherProps {
  /** Whether the AI Support Agent / Copilot chat drawer is currently open. */
  isChatOpen: boolean;
  /** Opens the Support Agent chat drawer when the launcher is clicked. */
  onOpenChat: () => void;
}

const EXPANDED_FRAME = 28; // Balanced pose: centered smiling bot with all 4 bubbles fully expanded
const EXPAND_FPS = 30; // Native After Effects speed (~0.93s expand on hover)
const COLLAPSE_FPS = 30; // Normal collapse speed matching expand
const IDLE_OFFSET_X = 56; // Tuck idle bot snugly toward bottom-right corner
const IDLE_OFFSET_Y = 26;

/**
 * Floating bottom-right Support Agent launcher driven by the Lottie animation.
 * - Idle: tucks just the robot character snugly into the bottom-right corner (frame 0).
 * - Hover: glides smoothly into full view and expands once (0 -> 28), staying expanded.
 * - Mouse leave: smoothly dis-expands back (current -> 0) at normal speed and tucks into the corner.
 * - Click: opens the AI Support Agent chat drawer with zero square border/outline flash.
 */
export function SupportAgentLauncher({
  isChatOpen,
  onOpenChat,
}: SupportAgentLauncherProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const frameRef = useRef<number>(0);
  const targetFrameRef = useRef<number>(0);

  const [hovered, setHovered] = useState(false);

  const applyStagePosition = useCallback((frame: number) => {
    const el = containerRef.current;
    if (!el) return;
    const t = frame / EXPANDED_FRAME;
    const ease = t * t * (3 - 2 * t);
    const x = (1 - ease) * IDLE_OFFSET_X;
    const y = (1 - ease) * IDLE_OFFSET_Y;
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
  }, []);

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTimeRef.current = 0;
  }, []);

  const stepAnimation = useCallback(
    (now: number) => {
      const anim = animRef.current;
      if (!anim) {
        rafRef.current = null;
        return;
      }

      if (lastTimeRef.current === 0) {
        lastTimeRef.current = now;
      }

      // Clamp dt so tab-switch pauses never cause frame jumps
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = now;

      const current = frameRef.current;
      const target = targetFrameRef.current;
      const diff = target - current;

      if (Math.abs(diff) <= 0.01) {
        frameRef.current = target;
        anim.goToAndStop(target, true);
        applyStagePosition(target);
        rafRef.current = null;
        lastTimeRef.current = 0;
        return;
      }

      const speed = diff > 0 ? EXPAND_FPS : COLLAPSE_FPS;
      const delta = Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
      const next = Math.max(0, Math.min(EXPANDED_FRAME, current + delta));

      frameRef.current = next;
      anim.goToAndStop(next, true);
      applyStagePosition(next);
      rafRef.current = requestAnimationFrame(stepAnimation);
    },
    [applyStagePosition]
  );

  const animateToFrame = useCallback(
    (target: number) => {
      targetFrameRef.current = target;
      if (rafRef.current === null) {
        lastTimeRef.current = 0;
        rafRef.current = requestAnimationFrame(stepAnimation);
      }
    },
    [stepAnimation]
  );

  useEffect(() => {
    let mounted = true;
    let instance: AnimationItem | null = null;

    const init = async () => {
      if (!containerRef.current) return;
      const lottieModule = await import("lottie-web");
      const lottie = lottieModule.default ?? lottieModule;
      if (!mounted || !containerRef.current) return;

      instance = lottie.loadAnimation({
        container: containerRef.current,
        renderer: "svg",
        loop: false,
        autoplay: false,
        animationData: supportAgentAnimation,
        rendererSettings: {
          preserveAspectRatio: "xMidYMid meet",
          progressiveLoad: false,
        },
      });

      instance.setSubframe(true);
      instance.goToAndStop(frameRef.current, true);
      applyStagePosition(frameRef.current);
      animRef.current = instance;

      if (Math.abs(targetFrameRef.current - frameRef.current) > 0.01) {
        animateToFrame(targetFrameRef.current);
      }
    };

    void init();

    return () => {
      mounted = false;
      stopRaf();
      if (instance) {
        instance.destroy();
      }
      animRef.current = null;
    };
  }, [animateToFrame, applyStagePosition, stopRaf]);

  useEffect(() => {
    if (isChatOpen) {
      setHovered(false);
      stopRaf();
      frameRef.current = 0;
      targetFrameRef.current = 0;
      if (animRef.current) {
        animRef.current.goToAndStop(0, true);
      }
      applyStagePosition(0);
    }
  }, [applyStagePosition, isChatOpen, stopRaf]);

  const handleMouseEnter = () => {
    setHovered(true);
    animateToFrame(EXPANDED_FRAME);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    animateToFrame(0);
  };

  const handleActivate = () => {
    onOpenChat();
  };

  return (
    <div
      className={`support-agent-launcher pointer-events-none fixed bottom-3 right-3 z-40 h-[196px] w-[220px] select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isChatOpen
          ? "translate-y-4 scale-90 opacity-0"
          : "translate-y-0 scale-100 opacity-100"
      }`}
    >
      {/* Fixed-size, 100% transparent Lottie canvas — tucks smoothly into corner when idle */}
      <div
        ref={containerRef}
        aria-hidden="true"
        style={{
          transform: `translate3d(${IDLE_OFFSET_X}px, ${IDLE_OFFSET_Y}px, 0)`,
        }}
        className="pointer-events-none absolute bottom-4 left-0 h-[180px] w-[220px] will-change-transform"
      />

      {/* Borderless interactive trigger (compact over tucked bot when idle, expanded on hover) */}
      <div
        role="button"
        tabIndex={-1}
        aria-label="Open Support Agent Chat"
        draggable={false}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleActivate}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{
          outline: "none",
          border: "none",
          boxShadow: "none",
          background: "transparent",
          WebkitTapHighlightColor: "transparent",
        }}
        className={`support-agent-trigger absolute cursor-pointer border-0 bg-transparent p-0 outline-none ${
          isChatOpen ? "pointer-events-none" : "pointer-events-auto"
        } ${
          hovered
            ? "inset-0"
            : "bottom-[14px] right-[8px] h-[92px] w-[86px] rounded-full"
        }`}
      />

      {/* Floating Support Agent pill label — fades in smoothly while hovered */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex justify-center">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full bg-slate-900/90 px-3 py-1 text-[11px] font-semibold tracking-wide text-cyan-100 shadow-lg backdrop-blur-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            hovered
              ? "translate-y-0 scale-100 opacity-100"
              : "translate-y-2 scale-95 opacity-0"
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
          Ask Sage · Support Bot
        </span>
      </div>
    </div>
  );
}
