import React from "react";

export type WildcardRarity = "common" | "uncommon" | "rare" | "mythic";

interface WildcardLotusCardProps {
  rarity: WildcardRarity;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

export const WildcardLotusCard: React.FC<WildcardLotusCardProps> = ({
  rarity,
  size = "md",
  className = "",
}) => {
  // MTGA Authentic Wildcard Card dimensions (2.5 : 3.5 aspect ratio)
  const dimensions = {
    sm: { w: 22, h: 30, iconSize: "text-xs" },
    md: { w: 28, h: 38, iconSize: "text-sm" },
    lg: { w: 36, h: 50, iconSize: "text-base" },
    xl: { w: 44, h: 60, iconSize: "text-xl" },
  }[size];

  // Zero CSS drop-shadow/box-shadow glow filters for smooth 60fps WebKitGTK scrolling.
  const theme = {
    common: {
      border: "border-slate-400/80",
      bgGradient: "from-slate-500/85 via-neutral-900 to-black",
      innerBorder: "border-slate-300/45",
      iconColor: "text-slate-100",
      title: "Common Wildcard",
    },
    uncommon: {
      border: "border-sky-400/90",
      bgGradient: "from-sky-500/85 via-cyan-950 to-black",
      innerBorder: "border-sky-300/50",
      iconColor: "text-sky-200",
      title: "Uncommon Wildcard",
    },
    rare: {
      border: "border-amber-400",
      bgGradient: "from-amber-500/90 via-amber-950 to-black",
      innerBorder: "border-amber-300/55",
      iconColor: "text-amber-200",
      title: "Rare Wildcard",
    },
    mythic: {
      border: "border-orange-500",
      bgGradient: "from-orange-500 via-red-950 to-black",
      innerBorder: "border-orange-300/60",
      iconColor: "text-orange-200",
      title: "Mythic Rare Wildcard",
    },
  }[rarity];

  return (
    <div
      className={`relative rounded-[2px] border-2 bg-gradient-to-b flex flex-col items-center justify-center shrink-0 overflow-hidden ${theme.border} ${theme.bgGradient} ${className}`}
      style={{
        width: `${dimensions.w}px`,
        height: `${dimensions.h}px`,
      }}
      title={theme.title}
    >
      {/* Authentic inner card border frame */}
      <div
        className={`absolute inset-[1.5px] rounded-[1px] border ${theme.innerBorder} pointer-events-none`}
      />

      {/* Center oval vignette matching authentic MTG card back oval */}
      <div className="w-[72%] h-[72%] rounded-full bg-black/55 border border-white/15 flex items-center justify-center pointer-events-none">
        <i className={`ms ms-planeswalker ${theme.iconColor} ${dimensions.iconSize} leading-none`} />
      </div>
    </div>
  );
};
