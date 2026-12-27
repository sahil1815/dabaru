import React from "react";
import { type Color, type PieceSymbol } from "chess.js";

export type PieceCode =
  | "wK" | "wQ" | "wR" | "wB" | "wN" | "wP"
  | "bK" | "bQ" | "bR" | "bB" | "bN" | "bP";

interface StauntonPieceProps {
  color: Color;
  type: PieceSymbol;
  className?: string;
}

/**
 * Crisp Chess.com Neo/Standard-style Staunton vector SVG pieces.
 * White pieces: bright ivory fill with subtle shading and sharp dark outlines.
 * Black pieces: deep charcoal fill with crisp light interior detailing.
 * Strictly zero Unicode text glyphs.
 */
export const StauntonPiece = React.memo(function StauntonPiece({ color, type, className = "w-full h-full" }: StauntonPieceProps) {
  const isWhite = color === "w";
  const fill = isWhite ? "#FFFFFF" : "#363431";
  const shade = isWhite ? "#EAE8DF" : "#21201D";
  const stroke = isWhite ? "#2C2A27" : "#181715";
  const detail = isWhite ? "#2C2A27" : "#DCDAD2";
  const highlight = isWhite ? "#FFFFFF" : "#56534D";

  const common = {
    viewBox: "0 0 45 45",
    className,
    "aria-hidden": true as const,
    draggable: false as const,
  };

  switch (type) {
    case "p":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Wide stepped Staunton pedestal base + concave tapered stem */}
            <path
              d="M11 39.5 L34 39.5 C34 36.7 32.5 34.7 30.2 33.8 L29.2 31.8 C27.2 28.4 25.8 24.4 25.6 19.6 L19.4 19.6 C19.2 24.4 17.8 28.4 15.8 31.8 L14.8 33.8 C12.5 34.7 11 36.7 11 39.5 Z"
              fill={fill}
            />
            {/* Right-side body shading */}
            <path
              d="M22.5 20.2 L24.9 20.2 C25.1 24.7 26.4 28.5 28.4 31.9 L29.4 34.3 C31.7 35 33.1 36.6 33.2 38.8 L22.5 38.8 Z"
              fill={shade}
              stroke="none"
            />
            {/* Narrow classic collar ring */}
            <path
              d="M16.4 19.6 C15.2 19.6 15.2 16.9 16.6 16.6 L28.4 16.6 C29.8 16.9 29.8 19.6 28.6 19.6 Z"
              fill={fill}
            />
            {/* Right-side collar shading */}
            <path
              d="M22.5 17.2 L28.1 17.2 C28.9 17.4 28.9 19 28.1 19 L22.5 19 Z"
              fill={shade}
              stroke="none"
            />
            {/* Spherical head */}
            <circle cx="22.5" cy="11.4" r="4.9" fill={fill} />
            {/* Head right shading */}
            <path
              d="M22.5 7.2 A4.2 4.2 0 0 1 22.5 15.6 A2.7 4.2 0 0 0 22.5 7.2 Z"
              fill={shade}
              stroke="none"
            />
            {/* Specular highlight on head */}
            <ellipse cx="20.6" cy="9.9" rx="1.25" ry="1.8" transform="rotate(-18 20.6 9.9)" fill={highlight} stroke="none" opacity="0.58" />
            {/* Subtle highlight bar on stem */}
            <path d="M19.8 21.8 C19.4 25.4 18.6 28.4 17.2 31.1" fill="none" stroke={highlight} strokeWidth="1.6" opacity="0.48" />
            {/* Crisp interior detail lines */}
            <path d="M16.2 32.3 Q22.5 33.4 28.8 32.3" fill="none" stroke={detail} strokeWidth="1.15" opacity="0.88" />
            <path d="M12.6 36.2 Q22.5 37.3 32.4 36.2" fill="none" stroke={detail} strokeWidth="1.15" opacity="0.82" />
            <line x1="11" y1="39.5" x2="34" y2="39.5" stroke={stroke} strokeWidth="1.75" />
          </g>
        </svg>
      );

    case "r":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Base */}
            <path d="M9 39.5 L36 39.5 L36 36 L9 36 Z" fill={fill} />
            <path d="M11.5 36 L12.5 32.5 L32.5 32.5 L33.5 36 Z" fill={fill} />
            {/* Tower body */}
            <path d="M14 32.5 L14.5 16 L30.5 16 L31 32.5 Z" fill={fill} />
            {/* Body right shade */}
            <path d="M24.2 16.5 L29.8 16.5 L30.2 32 L24.5 32 Z" fill={shade} stroke="none" />
            {/* Battlement collar */}
            <path d="M11 13.5 L34 13.5 L31 16.5 L14 16.5 Z" fill={fill} />
            {/* Battlements / crenellations */}
            <path d="M11 13.5 L11 7.5 L16 7.5 L16 10.5 L19.8 10.5 L19.8 7.5 L25.2 7.5 L25.2 10.5 L29 10.5 L29 7.5 L34 7.5 L34 13.5 Z" fill={fill} />
            {/* Right shade on battlements */}
            <path d="M29.6 8.2 L33.2 8.2 L33.2 12.8 L29.6 12.8 Z" fill={shade} stroke="none" />
            {/* Crisp horizontal interior lines */}
            <line x1="12" y1="13.5" x2="33" y2="13.5" stroke={detail} strokeWidth="1.25" />
            <line x1="14.5" y1="16.5" x2="30.5" y2="16.5" stroke={detail} strokeWidth="1.25" />
            <line x1="13.2" y1="32.5" x2="31.8" y2="32.5" stroke={detail} strokeWidth="1.25" />
            <line x1="10.2" y1="36" x2="34.8" y2="36" stroke={detail} strokeWidth="1.2" />
            {/* Subtle highlight bar */}
            <rect x="16.8" y="18.2" width="2.1" height="12.2" rx="1" fill={highlight} stroke="none" opacity="0.45" />
          </g>
        </svg>
      );

    case "n":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Base */}
            <path d="M9.5 39.5 L35.5 39.5 L35.5 36.2 C35.5 34.4 33.8 33.4 31.8 33 L13.2 33 C11.2 33.4 9.5 34.4 9.5 36.2 Z" fill={fill} />
            {/* Horse head & neck silhouette */}
            <path
              d="M12.8 33 C13.2 28.5 14.5 24 19.2 20.8 C16.2 21.8 14.2 22.8 12.3 24.4 C10.6 25.8 8.7 25.3 8 23.6 C7.4 22.1 8 20.3 9.4 18.8 L13.8 14.4 C14.6 12.8 15 10.6 15.2 9.4 C16.6 8.8 18.2 9.2 19.2 10.4 C20 7.8 21.6 6.2 23.2 5.4 C23.6 7.1 23.4 8.6 22.9 9.7 C29.5 10.5 34.4 15.5 34.7 23.8 C34.8 27.2 33.8 30.3 32.2 33 Z"
              fill={fill}
            />
            {/* Mane shading along right/back curve */}
            <path
              d="M23.2 10.6 C29.1 11.7 33.6 16.4 33.8 24.1 C33.9 27.2 33 30.1 31.4 32.3 L25.6 32.3 C27.2 28.2 28.1 23.6 26.8 18.5 C25.9 14.8 24.1 12.5 22.3 10.8 Z"
              fill={shade}
              stroke="none"
            />
            {/* Mane ridge line */}
            <path d="M24.2 11.2 C28.6 13.8 30.9 18.8 30.6 26.6" fill="none" stroke={detail} strokeWidth="1.25" opacity="0.9" />
            {/* Eye */}
            <ellipse cx="16.8" cy="14.9" rx="1.15" ry="1.65" transform="rotate(24 16.8 14.9)" fill={detail} stroke="none" />
            {/* Nostril */}
            <ellipse cx="10.4" cy="21.9" rx="0.95" ry="1.35" transform="rotate(-35 10.4 21.9)" fill={detail} stroke="none" />
            {/* Jawline */}
            <path d="M18.6 21.2 C21.2 19.7 22.8 18.2 23.6 16.5" fill="none" stroke={detail} strokeWidth="1.25" />
            {/* Ear accent */}
            <path d="M19.8 10.2 L21.4 12.2" fill="none" stroke={detail} strokeWidth="1.2" />
            {/* Base line */}
            <line x1="10.5" y1="36.2" x2="34.5" y2="36.2" stroke={detail} strokeWidth="1.2" opacity="0.85" />
          </g>
        </svg>
      );

    case "b":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Draped bottom ribbons / base */}
            <path d="M8.5 38.8 C12 37.5 16.2 38.5 19.5 36.2 L25.5 36.2 C28.8 38.5 33 37.5 36.5 38.8 C35.5 40.3 33.4 40.9 31.2 40.3 C28 39.4 25.2 38.4 22.5 39.4 C19.8 38.4 17 39.4 13.8 40.3 C11.6 40.9 9.5 40.3 8.5 38.8 Z" fill={fill} />
            {/* Finial ball */}
            <circle cx="22.5" cy="7.2" r="2.7" fill={fill} />
            {/* Mitre body */}
            <path
              d="M15.8 35.8 L15.8 31.8 C12.4 29.2 11.4 25 12.8 20.5 C14.3 15.6 18.6 11.8 22.5 9.8 C26.4 11.8 30.7 15.6 32.2 20.5 C33.6 25 32.6 29.2 29.2 31.8 L29.2 35.8 Z"
              fill={fill}
            />
            {/* Right shading */}
            <path
              d="M22.5 10.6 C26.1 12.5 30 16.1 31.4 20.7 C32.7 24.8 31.7 28.6 28.4 31.3 L28.4 35 L23.4 35 C25 29.6 25.5 22.2 22.5 10.6 Z"
              fill={shade}
              stroke="none"
            />
            {/* Iconic diagonal mitre cut */}
            <path d="M25.2 15.4 L28.8 12.4" stroke={stroke} strokeWidth="2.2" fill="none" opacity="0" />
            <path d="M23.5 17.8 L28.9 14.3" stroke={isWhite ? "#2B2926" : "#181715"} strokeWidth="2.2" fill="none" />
            {!isWhite && <path d="M23.8 17.6 L28.7 14.5" stroke={detail} strokeWidth="0.9" fill="none" opacity="0.65" />}
            {/* Inner cross */}
            <path d="M22.5 19.2 L22.5 26.8 M18.7 23 L26.3 23" fill="none" stroke={detail} strokeWidth="1.75" strokeLinecap="round" />
            {/* Collar lines */}
            <path d="M15.8 31.6 Q22.5 33.6 29.2 31.6" fill="none" stroke={detail} strokeWidth="1.25" />
            <path d="M15.8 34.4 Q22.5 36.1 29.2 34.4" fill="none" stroke={detail} strokeWidth="1.2" />
            {/* Highlight */}
            <path d="M17.2 18.8 C15.8 21.5 15.3 24.5 16 27.3" fill="none" stroke={highlight} strokeWidth="1.8" opacity="0.5" />
          </g>
        </svg>
      );

    case "q":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Crown body */}
            <path
              d="M9.8 28.5 L5.6 14.2 L14.4 22.8 L15.2 11.4 L20 21.5 L22.5 9.2 L25 21.5 L29.8 11.4 L30.6 22.8 L39.4 14.2 L35.2 28.5 Z"
              fill={fill}
            />
            {/* Right shading inside crown */}
            <path
              d="M22.5 10.6 L24.8 22.1 L29.5 12.6 L30.2 23.6 L38.2 15.7 L34.6 27.8 L24 27.8 Z"
              fill={shade}
              stroke="none"
            />
            {/* Jewels / orbs on tips */}
            <circle cx="5.2" cy="12.5" r="2.2" fill={fill} />
            <circle cx="15.0" cy="9.4" r="2.2" fill={fill} />
            <circle cx="22.5" cy="7.2" r="2.4" fill={fill} />
            <circle cx="30.0" cy="9.4" r="2.2" fill={fill} />
            <circle cx="39.8" cy="12.5" r="2.2" fill={fill} />
            {/* Base skirt */}
            <path d="M9.8 28.5 C9.8 31.8 10.6 34.4 11.8 36.2 C16.5 34.6 28.5 34.6 33.2 36.2 C34.4 34.4 35.2 31.8 35.2 28.5 Z" fill={fill} />
            {/* Rounded bottom lip */}
            <path d="M10.4 36.5 C15.2 34.4 29.8 34.4 34.6 36.5 L34.2 39.2 C29.4 37.5 15.6 37.5 10.8 39.2 Z" fill={fill} />
            {/* Interior band lines */}
            <path d="M10.8 29.2 Q22.5 26.8 34.2 29.2" fill="none" stroke={detail} strokeWidth="1.25" />
            <path d="M11.6 32.8 Q22.5 30.8 33.4 32.8" fill="none" stroke={detail} strokeWidth="1.2" />
            <path d="M12.2 36.1 Q22.5 34.3 32.8 36.1" fill="none" stroke={detail} strokeWidth="1.15" />
            {/* Subtle highlight orbs */}
            <circle cx="15.2" cy="31.2" r="1.1" fill={detail} stroke="none" opacity="0.65" />
            <circle cx="22.5" cy="30.5" r="1.1" fill={detail} stroke="none" opacity="0.65" />
            <circle cx="29.8" cy="31.2" r="1.1" fill={detail} stroke="none" opacity="0.65" />
          </g>
        </svg>
      );

    case "k":
      return (
        <svg {...common}>
          <g stroke={stroke} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
            {/* Cross */}
            <path d="M22.5 12.2 L22.5 4.2" fill="none" stroke={stroke} strokeWidth="2.8" />
            <path d="M18.6 7.8 L26.4 7.8" fill="none" stroke={stroke} strokeWidth="2.8" />
            {!isWhite && (
              <>
                <path d="M22.5 11.8 L22.5 4.8" fill="none" stroke={detail} strokeWidth="0.9" opacity="0.85" />
                <path d="M19.2 7.8 L25.8 7.8" fill="none" stroke={detail} strokeWidth="0.9" opacity="0.85" />
              </>
            )}
            {/* Center pinnacle */}
            <path d="M22.5 12.5 C19.5 12.5 18.2 15.8 19.6 19.4 L25.4 19.4 C26.8 15.8 25.5 12.5 22.5 12.5 Z" fill={fill} />
            {/* Twin rounded lobes */}
            <path
              d="M11.6 32.5 C9.2 28.5 6.4 23.4 7.6 18.8 C8.8 14.3 14.6 13.8 18.5 17.5 C20.4 19.3 21.6 21.2 22.5 22.8 C23.4 21.2 24.6 19.3 26.5 17.5 C30.4 13.8 36.2 14.3 37.4 18.8 C38.6 23.4 35.8 28.5 33.4 32.5 Z"
              fill={fill}
            />
            {/* Right shading */}
            <path
              d="M22.5 23.4 C23.5 21.6 24.7 19.7 26.6 18 C30.2 14.7 35.3 15.1 36.5 19.1 C37.5 23.1 35 27.6 32.6 31.8 L23.5 31.8 Z"
              fill={shade}
              stroke="none"
            />
            {/* Base */}
            <path d="M11.2 32.5 C16.4 30.2 28.6 30.2 33.8 32.5 L33.8 36.5 C28.6 34.4 16.4 34.4 11.2 36.5 Z" fill={fill} />
            <path d="M11.8 36.5 C16.8 34.6 28.2 34.6 33.2 36.5 L32.8 39.4 C28 37.8 17 37.8 12.2 39.4 Z" fill={fill} />
            {/* Inner contour arcs */}
            <path d="M12.2 28.8 C10.4 25.5 9.2 22 10.2 19.2 C11.1 16.8 14.2 16.7 16.9 19.2" fill="none" stroke={detail} strokeWidth="1.25" opacity="0.85" />
            <path d="M32.8 28.8 C34.6 25.5 35.8 22 34.8 19.2 C33.9 16.8 30.8 16.7 28.1 19.2" fill="none" stroke={detail} strokeWidth="1.25" opacity="0.85" />
            <path d="M22.5 22.8 L22.5 30.4" fill="none" stroke={detail} strokeWidth="1.25" />
            <path d="M12.2 34.3 Q22.5 32.4 32.8 34.3" fill="none" stroke={detail} strokeWidth="1.2" />
            <path d="M12.8 37.4 Q22.5 35.6 32.2 37.4" fill="none" stroke={detail} strokeWidth="1.15" />
          </g>
        </svg>
      );
  }
});

export function PieceByCode({ code, className }: { code: PieceCode; className?: string }) {
  const color = code[0] as Color;
  const type = code[1].toLowerCase() as PieceSymbol;
  return <StauntonPiece color={color} type={type} className={className} />;
}
