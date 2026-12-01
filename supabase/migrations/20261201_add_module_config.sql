-- Which modules and features the user has switched off, and which card sits in
-- each home screen slot. Both are jsonb; NULL means the app default (everything
-- on, default cards).
--   module_config:   { "disabledModules": ["reading"], "disabledFeatures": ["calendar.planner"] }
--   dashboard_slots: { "small1": "shoppingLink", "large2": null }
alter table public.user_settings
  add column if not exists module_config jsonb,
  add column if not exists dashboard_slots jsonb;
