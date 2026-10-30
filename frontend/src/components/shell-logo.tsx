interface ShellLogoProps {
  size?: number
  className?: string
}

export function ShellLogo({ size = 24, className }: ShellLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 460 460"
      preserveAspectRatio="xMidYMid meet"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <clipPath id="shell-logo-circle">
          <circle cx="230" cy="230" r="230" />
        </clipPath>
      </defs>
      <g fill="currentColor">
        <image
          href="/logo.png"
          width="460"
          height="460"
          clipPath="url(#shell-logo-circle)"
          preserveAspectRatio="xMidYMid slice"
        />
      </g>
    </svg>
  )
}
