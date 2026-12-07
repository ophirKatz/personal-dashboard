-- Per-user progress in the puzzle games (Petdoku, Pointers, Maze Paint). The levels themselves are the
-- same for everyone and live in code (src/features/games/levels); only which levels a user has completed
-- is stored here. A level unlocks once the one before it is completed.
create table public.game_level_progress (
  user_id uuid not null default auth.uid(),
  game_key text not null check (game_key in ('petdoku', 'pointers', 'mazePaint')),
  level integer not null check (level between 1 and 1000),
  completed_at timestamptz not null default now(),
  primary key (user_id, game_key, level)
);

alter table public.game_level_progress enable row level security;

create policy "user owns game_level_progress"
  on public.game_level_progress
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
