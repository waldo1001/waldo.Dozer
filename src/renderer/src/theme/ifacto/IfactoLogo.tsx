import logoUrl from './ifacto-logo.svg'

/** Slice 55 B5: the iFacto wordmark. A local file, never a network fetch. */
export function IfactoLogo({ className, alt }: { className: string; alt: string }): React.JSX.Element {
  return <img className={className} src={logoUrl} alt={alt} draggable={false} />
}
