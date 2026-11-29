"use client";

import React, { useState } from "react";
import { Bot } from "lucide-react";
import { getBotPersona } from "@/components/agents/botPersonas";

interface BotAvatarProps {
  botId?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  online?: boolean;
  animated?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<BotAvatarProps["size"]>, { box: string; dot: string; icon: string }> = {
  xs: { box: "h-7 w-7 rounded-xl", dot: "h-2 w-2 -bottom-0.5 -right-0.5 border", icon: "h-3.5 w-3.5" },
  sm: { box: "h-9 w-9 rounded-xl", dot: "h-2.5 w-2.5 -bottom-0.5 -right-0.5 border-2", icon: "h-4 w-4" },
  md: { box: "h-12 w-12 rounded-2xl", dot: "h-3 w-3 -bottom-0.5 -right-0.5 border-2", icon: "h-5 w-5" },
  lg: { box: "h-14 w-14 rounded-2xl", dot: "h-3.5 w-3.5 -bottom-0.5 -right-0.5 border-2", icon: "h-6 w-6" },
  xl: { box: "h-20 w-20 rounded-3xl", dot: "h-4 w-4 bottom-0 right-0 border-2", icon: "h-8 w-8" },
};

export function BotAvatar({
  botId,
  size = "md",
  online = false,
  animated = false,
  className = "",
}: BotAvatarProps) {
  const persona = getBotPersona(botId);
  const [imgError, setImgError] = useState(false);
  const dims = SIZE_MAP[size];

  return (
    <div
      className={`relative inline-flex shrink-0 select-none items-center justify-center bg-gradient-to-br ${persona.gradientBg} ring-2 ${persona.ringClass} shadow-xs ${
        animated ? "transition-transform duration-300 hover:-translate-y-0.5 hover:scale-105" : ""
      } ${dims.box} ${className}`}
      title={`${persona.name} — ${persona.roleTitle}`}
    >
      {!imgError ? (
        <img
          src={persona.avatar}
          alt={`${persona.name} (${persona.roleTitle})`}
          onError={() => setImgError(true)}
          className={`h-full w-full object-cover ${dims.box}`}
        />
      ) : (
        <Bot className={`${dims.icon} ${persona.textClass}`} />
      )}

      {online ? (
        <span
          title="Ready"
          className={`absolute rounded-full border-white bg-emerald-500 ${dims.dot}`}
        >
          <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60" />
        </span>
      ) : null}
    </div>
  );
}
