import { useId } from "react";

export function Logo({ size = 34 }: { size?: number }) {
  const id = "bapg" + useId().replace(/:/g, "");
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1fd08c" />
          <stop offset="1" stopColor="#0e7a5a" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="128" fill={`url(#${id})`} />
      <path
        d="M196 168h82c42 0 68 21 68 54 0 22-12 38-31 45 25 6 41 25 41 51 0 38-29 62-76 62h-84zm48 84h28c17 0 27-8 27-22s-10-21-27-21h-28zm0 92h34c19 0 30-9 30-24s-11-24-30-24h-34z"
        fill="#fff"
      />
    </svg>
  );
}
