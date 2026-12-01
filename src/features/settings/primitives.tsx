import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react'
import { cn } from '../../utils'
import { Switch } from '../../components/ui/switch'
import { SETTINGS_PAGES, SETTINGS_ROOT, settingsBackTarget, type SettingsPageId } from '../../lib/settingsNav'

/**
 * A Settings screen: back link to the parent, a large title, then its sections. Without an id it is the root.
 * A page that isn't in the settings tree (one per module) passes its own title and back link instead.
 */
export function SettingsPage({
  id,
  title: ownTitle,
  back: ownBack,
  children,
}: {
  id?: SettingsPageId
  title?: string
  back?: { path: string; title: string }
  children: ReactNode
}) {
  const title = ownTitle ?? (id ? SETTINGS_PAGES[id].title : SETTINGS_ROOT.title)
  const back = ownBack ?? (id ? settingsBackTarget(id) : null)
  return (
    <div>
      {back && (
        <Link
          to={back.path}
          className="inline-flex items-center -ml-1.5 mb-1 py-1 pr-2 text-primary font-medium rounded-lg hover:opacity-80 transition-opacity"
        >
          <ChevronLeft className="h-5 w-5" />
          {back.title}
        </Link>
      )}
      <h1 className="text-2xl font-bold mb-6">{title}</h1>
      <div className="space-y-6">{children}</div>
    </div>
  )
}

/** An optional small-caps header, the content, and an optional grey footer explaining it. */
export function SettingsSection({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2 px-1">{title}</h2>}
      {children}
      {footer && <div className="text-xs text-muted-foreground mt-2 px-1 space-y-1">{footer}</div>}
    </section>
  )
}

/** Rows stacked inside one rounded card, separated by hairlines. */
export function SettingsList({ children }: { children: ReactNode }) {
  return <div className="bg-card border border-border rounded-2xl overflow-hidden divide-y divide-border">{children}</div>
}

/** A padded card for free-form content (editors, pickers) that isn't a list of rows. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('bg-card border border-border rounded-2xl p-4', className)}>{children}</div>
}

/** The colored rounded square with a white glyph that leads a row. */
export function IconTile({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white', color)}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
  )
}

/** A row that opens a child page. Its label and path come from the settings tree. */
export function SettingsLinkRow({
  page,
  icon,
  color,
  value,
}: {
  page: SettingsPageId
  icon: LucideIcon
  color: string
  /** Short current value shown before the chevron. */
  value?: string
}) {
  const { path, title } = SETTINGS_PAGES[page]
  return (
    <Link to={path} className="flex items-center gap-3 px-4 py-3 min-h-[3.25rem] hover:bg-accent/60 active:bg-accent transition-colors">
      <IconTile icon={icon} color={color} />
      <span className="flex-1 min-w-0 font-medium truncate">{title}</span>
      {value && <span className="text-sm text-muted-foreground shrink-0">{value}</span>}
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
    </Link>
  )
}

/** A label (and optional description) with a switch on the right. */
export function SettingsSwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  loading,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: () => void
  disabled?: boolean
  /** The stored value isn't known yet: show no switch rather than a wrong one. */
  loading?: boolean
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 min-h-[3.25rem]">
      <div className="flex-1 min-w-0">
        <p className="font-medium">{label}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {!loading && <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} />}
    </div>
  )
}

export function SettingsSpinner() {
  return (
    <div className="flex justify-center py-4">
      <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  )
}
