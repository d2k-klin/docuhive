/** A stack of pages inside the same hexagon used on the archive box. */
export function HiveMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 36"
      className="size-8 shrink-0 text-primary"
    >
      <path
        fill="currentColor"
        d="M14 1a4 4 0 0 1 4 0l12 7a4 4 0 0 1 2 3.5v13a4 4 0 0 1-2 3.5l-12 7a4 4 0 0 1-4 0L2 28a4 4 0 0 1-2-3.5v-13A4 4 0 0 1 2 8Z"
      />
      <path fill="var(--primary-fg)" d="m6 13 10-5 10 5-10 5Z" />
      <path
        fill="none"
        stroke="var(--primary-fg)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        d="m7 18 9 4.5 9-4.5M7 23l9 4.5 9-4.5"
      />
    </svg>
  );
}

/** Decorative, local artwork. The pages contain no user data. */
export function ArchiveArt({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 340 164"
      aria-hidden="true"
      className={className}
      fill="none"
    >
      <defs>
        <linearGradient id="box" x2=".8" y2="1">
          <stop stopColor="var(--art-sky)" />
          <stop offset="1" stopColor="var(--art-blue)" />
        </linearGradient>
        <linearGradient id="tab" x2="0" y2="1">
          <stop stopColor="var(--art-gold)" />
          <stop offset="1" stopColor="var(--art-orange)" />
        </linearGradient>
      </defs>
      <g stroke="currentColor" opacity=".22" strokeLinejoin="round">
        <path d="m48 48 22-13 22 13v26L70 87 48 74Zm44 0 22-13 22 13v26l-22 13-22-13Zm-22 39 22-13 22 13v26l-22 13-22-13Zm192-19 22-13 22 13v26l-22 13-22-13Z" />
        <path
          strokeDasharray="3 5"
          strokeWidth="2"
          d="M0 114c40 15 68 3 55-16-16-24-52 15 3 29 60 15 61-83 128-89s73 31 107-12"
        />
      </g>
      <path
        fill="currentColor"
        opacity=".12"
        d="m86 130 102-22 109 18-98 33Z"
      />
      <path fill="var(--art-ink)" d="m102 77 76-19 86 13-70 27Z" />
      <g transform="rotate(12 216 55)">
        <rect x="177" y="12" width="70" height="90" rx="6" fill="url(#tab)" />
        <rect
          x="191"
          y="6"
          width="36"
          height="17"
          rx="5"
          fill="var(--art-gold)"
        />
        <rect
          x="185"
          y="23"
          width="55"
          height="78"
          rx="4"
          fill="var(--art-paper)"
        />
        <path
          stroke="var(--art-sky)"
          strokeWidth="4"
          strokeLinecap="round"
          d="M194 34h35m-35 9h28m-28 9h35"
        />
      </g>
      <g transform="rotate(-10 157 67)">
        <rect
          x="119"
          y="17"
          width="74"
          height="96"
          rx="6"
          fill="var(--art-mint)"
        />
        <path fill="var(--art-paper)" d="M132 13h44l21 21v76h-70V18q0-5 5-5Z" />
        <path fill="var(--art-ice)" d="M176 13v16q0 5 5 5h16Z" />
        <path
          stroke="var(--art-blue)"
          strokeWidth="5"
          strokeLinecap="round"
          d="M140 31h21"
        />
        <path
          stroke="var(--art-ice)"
          strokeWidth="4"
          strokeLinecap="round"
          d="M140 46h42m-42 9h35m-35 9h42"
        />
      </g>
      <path fill="var(--art-ice)" d="m129 87 65-19 70 3-70 27Z" />
      <path fill="var(--art-blue)" d="m194 93 70-22-6 55-64 23Z" />
      <path fill="url(#box)" d="m102 77 92 16v56l-86-17Z" />
      <path
        fill="var(--art-ink)"
        opacity=".55"
        d="m103 82 91 16 69-22-.6 7L194 106l-90-17Z"
      />
      <path fill="var(--art-sky)" d="m98 72 97 16v13L98 84Z" />
      <path fill="var(--art-blue)" d="m195 88 72-22v12l-72 23Z" />
      <path stroke="var(--art-ice)" strokeWidth="2" d="m98 72 97 16 72-22" />
      <path fill="var(--art-paper)" d="m128 101 42 8v17l-42-8Z" />
      <path
        stroke="var(--art-blue)"
        strokeLinecap="round"
        strokeWidth="3"
        d="m137 111 24 5"
      />
      <circle
        cx="248"
        cy="111"
        r="22"
        fill="var(--art-teal)"
        stroke="var(--art-paper)"
        strokeWidth="4"
      />
      <path
        stroke="var(--art-paper)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m238 112 7 6 13-15"
      />
      <path
        fill="var(--art-gold)"
        d="m84 29 3 9 9 3-9 3-3 9-3-9-9-3 9-3Zm215 72 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z"
      />
      <path fill="var(--art-sky)" d="m276 27 43-14-17 31-7-12Z" />
      <path fill="var(--art-blue)" d="m295 32 24-19-29 17 1 10Z" />
    </svg>
  );
}
