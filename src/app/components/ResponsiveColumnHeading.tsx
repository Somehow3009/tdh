type Props = { label: string; icon: string };

/** Full labels on desktop; compact, titled icons on small screens. */
export default function ResponsiveColumnHeading({ label, icon }: Props) {
  return <>
    <span className="md:hidden" role="img" aria-label={label} title={label}>{icon}</span>
    <span className="hidden md:inline">{label}</span>
  </>;
}
