-- Baby checklist: things to take care of for a baby, ticked off by anyone in the family.
--
-- One list per baby. `section` is the heading an item is listed under (null for items added in the
-- app). Every baby starts with the post-birth paperwork list: the babies that already exist get it
-- below, and babies added later get it from a trigger.
--
-- As in the rest of the baby tracker, clients never remove rows (they set deleted_at), and there
-- is nothing here that removes objects (see CLAUDE.md).
-- Apart from this comment, the file is what is applied to the live project.

create table public.baby_checklist_items (
  id uuid primary key default gen_random_uuid(),
  baby_id uuid not null references public.babies(id) on delete cascade,
  section text check (char_length(btrim(section)) between 1 and 80),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  details text check (char_length(details) <= 500),
  position integer not null default 0,
  -- Set while the item is ticked.
  done_at timestamptz,
  done_by uuid references auth.users(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index baby_checklist_items_baby_idx on public.baby_checklist_items (baby_id, position, created_at);

-- Stamps who ticked an item, whatever the client sent.
create function private.touch_baby_checklist_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.done_at is null then
    new.done_by := null;
  elsif old.done_at is null then
    new.done_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger baby_checklist_items_touch
  before update on public.baby_checklist_items
  for each row execute function private.touch_baby_checklist_item();

-- The list every baby starts with.
create function private.seed_baby_checklist(p_baby_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.baby_checklist_items (baby_id, section, position, title, details)
  select p_baby_id, 'צ׳קליסט בירוקרטיה אחרי לידה', v.position, v.title, v.details
  from (values
    (1, 'קופת חולים', 'לרשום את התינוק, ולצרף גם לביטוח הסיעודי של הקופה, שהוא בלי עלות עד גיל 18.'),
    (2, 'ביטוח בריאות פרטי', 'כדאי לשקול להוסיף כיסוי למחלות קשות.'),
    (3, 'חיסכון לכל ילד', 'לבחור איפה הכסף ינוהל ובאיזה מסלול.'),
    (4, 'חיסכון נוסף', 'לפתוח לילד חיסכון נוסף, אם זה מתאים לכם.'),
    (5, 'נקודות זיכוי', 'לעדכן לשני בני הזוג, דרך המעסיק או רשות המסים.'),
    (6, 'חשבון המים', 'לעדכן את מספר הנפשות, כדי לקבל יותר מים בתעריף הנמוך.')
  ) as v(position, title, details)
$$;

create function private.seed_new_baby_checklist()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_baby_checklist(new.id);
  return new;
end;
$$;

-- Only the trigger and this migration call these.
revoke all on function private.seed_baby_checklist(uuid) from public;
revoke all on function private.seed_new_baby_checklist() from public;

create trigger babies_seed_checklist
  after insert on public.babies
  for each row execute function private.seed_new_baby_checklist();

select private.seed_baby_checklist(id) from public.babies;

alter table public.baby_checklist_items enable row level security;

revoke all on public.baby_checklist_items from anon, authenticated;

grant select on public.baby_checklist_items to authenticated;
grant insert (id, baby_id, title, position) on public.baby_checklist_items to authenticated;
grant update (done_at, deleted_at) on public.baby_checklist_items to authenticated;

create policy "members read baby_checklist_items" on public.baby_checklist_items
  for select to authenticated
  using (private.is_baby_member(baby_id));

create policy "members add baby_checklist_items" on public.baby_checklist_items
  for insert to authenticated
  with check (private.is_baby_member(baby_id));

create policy "members edit baby_checklist_items" on public.baby_checklist_items
  for update to authenticated
  using (private.is_baby_member(baby_id))
  with check (private.is_baby_member(baby_id));

alter publication supabase_realtime add table public.baby_checklist_items;
