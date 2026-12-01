import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, RotateCcw, ImagePlus, MoreHorizontal, Star, Users } from 'lucide-react'
import { supabase } from '../supabase'
import type { ShoppingItem } from '../supabase'
import type { User } from '@supabase/supabase-js'
import { Checkbox } from '../components/ui/checkbox'
import { Fab } from '../components/ui/fab'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs'
import { cn } from '../utils'
import { loadMembers, loadMyFamilies } from '../features/family/familyApi'
import type { FamilyMember, MyFamily } from '../features/family/familyTypes'
import ListDrawer from '../features/shopping/ListDrawer'
import ShoppingItemDrawer from '../features/shopping/ShoppingItemDrawer'
import { defaultList, isFamilyList, pickList, saveListId, savedListId, type ShoppingList } from '../features/shopping/shoppingLists'
import { useListItems } from '../features/shopping/useListItems'
import { useShoppingLists } from '../features/shopping/useShoppingLists'
import { useModules } from '../features/modules/useModules'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

const Spinner = () => (
  <div className="flex justify-center py-12">
    <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
)

export default function Shopping() {
  const { featureOn } = useModules()
  const familyListsOn = featureOn('shopping.familyLists')
  const [user, setUser] = useState<User | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  const { state: lists, reload: reloadLists, refresh: refreshLists } = useShoppingLists(user?.id ?? null, familyListsOn)
  const [families, setFamilies] = useState<MyFamily[]>([])
  const [members, setMembers] = useState<FamilyMember[]>([])

  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editingItem, setEditingItem] = useState<ShoppingItem | undefined>()
  // undefined: closed; null: a new list; a list: its options.
  const [listDrawer, setListDrawer] = useState<ShoppingList | null | undefined>(undefined)
  const imageInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user))
  }, [])

  // The families the person can share lists with (and whose lists' names to show).
  useEffect(() => {
    if (!user || !familyListsOn) {
      setFamilies([])
      return
    }
    loadMyFamilies(user.id).then(setFamilies, () => setFamilies([]))
  }, [user, familyListsOn])

  const ready = lists.status === 'ready' ? lists : null
  const fallback = ready && user ? defaultList(ready.all, ready.defaultId, user.id) : null
  const current = ready ? pickList(ready.shown, searchParams.get('list'), savedListId(), fallback) : null
  const isDefault = !!current && current.id === fallback?.id

  // Open the same list next time.
  useEffect(() => {
    if (current) saveListId(current.id)
  }, [current?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // On a family list, who added what.
  const familyId = current?.family_id ?? null
  useEffect(() => {
    if (!familyId) {
      setMembers([])
      return
    }
    loadMembers(familyId).then(setMembers, () => setMembers([]))
  }, [familyId])
  const names = useMemo(() => new Map(members.map(m => [m.user_id, m.display_name])), [members])

  const { state: items, toggle, remove, uncheckAll, added, refresh: refreshItems } = useListItems(current?.id ?? null)
  const allItems = items.status === 'ready' ? items.items : []
  const activeItems = allItems.filter(i => !i.checked)
  const completedItems = allItems.filter(i => i.checked)

  function openList(id: string) {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        next.set('list', id)
        return next
      },
      { replace: true },
    )
  }

  async function act(change: () => Promise<void>) {
    try {
      await change()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't save that change.")
    }
  }

  async function importFromImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !current) return

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setNotice('Please choose a JPEG, PNG, WebP, or GIF image.')
      return
    }

    setImporting(true)
    setNotice(null)
    try {
      const image = await readFileAsBase64(file)
      const { data, error } = await supabase.functions.invoke('extract-shopping-items', {
        body: { image, mediaType: file.type, listId: current.id },
      })
      if (error) {
        const body = await error.context?.json?.().catch(() => null)
        throw new Error(body?.message ?? body?.error ?? error.message ?? 'Import failed')
      }

      const imported: ShoppingItem[] = data?.items ?? []
      if (imported.length === 0) setNotice('No items found in that image.')
      else added(imported.filter(i => i.list_id === current.id))
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  function renderItem(item: ShoppingItem) {
    const author = current && isFamilyList(current) && item.user_id !== user?.id ? names.get(item.user_id) : undefined
    return (
      <div key={item.id} className={`flex items-center gap-3 p-3.5 bg-card border border-border rounded-xl transition-opacity ${item.checked ? 'opacity-50' : ''}`}>
        <Checkbox checked={item.checked} onCheckedChange={() => act(() => toggle(item))} />
        <span className="flex-1 min-w-0">
          <span className={`block ${item.checked ? 'line-through text-muted-foreground' : ''}`}>{item.name}</span>
          {author && <span className="block text-xs text-muted-foreground">Added by {author}</span>}
        </span>
        <button
          onClick={() => { setEditingItem(item); setShowForm(true) }}
          aria-label={`Edit ${item.name}`}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground"
        >
          <Pencil className="h-4 w-4" />
        </button>
        <button
          onClick={() => act(() => remove(item))}
          aria-label={`Remove ${item.name}`}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    )
  }

  const familyName = (id: string | null) => families.find(f => f.family.id === id)?.family.name
  const subtitle = current
    ? [
        isFamilyList(current) ? `Shared with ${familyName(current.family_id) ?? 'your family'}` : null,
        allItems.length > 0 ? `${completedItems.length}/${allItems.length} checked` : null,
      ].filter(Boolean).join(' · ')
    : ''

  return (
    <div className="p-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold truncate">{current?.name ?? 'Shopping'}</h1>
          {subtitle && <p className="text-sm text-muted-foreground truncate">{subtitle}</p>}
        </div>
        {current && featureOn('shopping.photoImport') && (
          <>
            <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={importFromImage} />
            <button
              onClick={() => imageInputRef.current?.click()}
              disabled={importing}
              className="p-2 rounded-lg hover:bg-accent text-muted-foreground disabled:opacity-50"
              title="Import from photo"
              aria-label="Import from photo"
            >
              {importing ? (
                <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
            </button>
          </>
        )}
        {completedItems.length > 0 && (
          <button
            onClick={() => act(uncheckAll)}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
            title="Uncheck all"
            aria-label="Uncheck all"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        {current && (
          <button
            onClick={() => setListDrawer(current)}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground"
            title="List options"
            aria-label="List options"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        )}
      </div>

      {ready && (
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Lists">
          {ready.shown.map(l => (
            <button
              key={l.id}
              type="button"
              aria-pressed={l.id === current?.id}
              onClick={() => openList(l.id)}
              className={cn(
                'flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm',
                l.id === current?.id ? 'border-primary bg-primary/10 font-semibold text-foreground' : 'border-border text-muted-foreground',
              )}
            >
              {isFamilyList(l) && <Users className="h-3.5 w-3.5" aria-label="Family list" />}
              {l.name}
              {l.id === fallback?.id && <Star className="h-3 w-3 fill-current" aria-label="Default list" />}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setListDrawer(null)}
            className="flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-border px-4 text-sm text-muted-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> New list
          </button>
        </div>
      )}

      {notice && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss" className="text-destructive/70 hover:text-destructive">✕</button>
        </div>
      )}

      {(lists.status === 'loading' || (current && items.status === 'loading')) && <Spinner />}

      {(lists.status === 'error' || items.status === 'error') && (
        <div className="mx-auto max-w-xs space-y-3 pt-12 text-center">
          <p className="font-medium">Couldn't load your shopping list</p>
          <button
            type="button"
            onClick={() => (lists.status === 'error' ? reloadLists() : refreshItems())}
            className="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            Try again
          </button>
        </div>
      )}

      {items.status === 'ready' && current && (
        <Tabs key={`items-${current.id}`} defaultValue="active">
          <TabsList className="w-full mb-4">
            <TabsTrigger value="active" className="flex-1">To buy ({activeItems.length})</TabsTrigger>
            <TabsTrigger value="completed" className="flex-1">Completed ({completedItems.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="active">
            <div className="space-y-2">
              {activeItems.map(renderItem)}
              {activeItems.length === 0 && (
                <div className="text-center py-16 text-muted-foreground">
                  <div className="text-4xl mb-3">🛒</div>
                  <p className="font-medium">No items yet — tap + to add one</p>
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="completed">
            <div className="space-y-2">
              {completedItems.map(renderItem)}
              {completedItems.length === 0 && (
                <div className="text-center py-16 text-muted-foreground">
                  <p className="font-medium">Nothing completed yet</p>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}

      {user && current && (
        <Fab onClick={() => { setEditingItem(undefined); setShowForm(true) }} aria-label="Add item">
          <Plus className="h-6 w-6" />
        </Fab>
      )}

      {user && current && showForm && (
        <ShoppingItemDrawer
          open={showForm}
          onClose={() => setShowForm(false)}
          onSave={refreshItems}
          item={editingItem}
          userId={user.id}
          listId={current.id}
          listName={ready && ready.shown.length > 1 ? current.name : undefined}
        />
      )}

      {user && ready && listDrawer !== undefined && (
        <ListDrawer
          key={`list-drawer-${listDrawer?.id ?? 'new'}`}
          open
          onClose={() => setListDrawer(undefined)}
          userId={user.id}
          families={families}
          lists={ready.all.filter(l => familyListsOn || !isFamilyList(l))}
          list={listDrawer}
          isDefault={!!listDrawer && listDrawer.id === fallback?.id}
          onChanged={openId => {
            refreshLists()
            if (openId) openList(openId)
          }}
        />
      )}
    </div>
  )
}
