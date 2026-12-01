export default function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-sm font-semibold">{title}</h2>
      {hint && <p className="px-1 text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  )
}
