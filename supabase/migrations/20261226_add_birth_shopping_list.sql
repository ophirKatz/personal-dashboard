-- Birth packing list: a new family shopping list, shared by everyone in the family.
--
-- Data only. It runs once: if the family already has a list with this name, nothing is added.
-- Lists have no headings, so each item starts with its bag. The mark added after each name
-- (U+200F) keeps the closing bracket in place in Hebrew text.
with family as (
  select f.id, f.created_by as user_id
  from public.babies b
  join public.families f on f.id = b.family_id
  where b.deleted_at is null
  order by b.created_at desc
  limit 1
),
new_list as (
  insert into public.shopping_lists (name, family_id, position, created_by)
  select 'הכנות ללידה',
         f.id,
         (select coalesce(max(l.position), 0) + 1 from public.shopping_lists l where l.family_id = f.id),
         f.user_id
  from family f
  where not exists (
    select 1 from public.shopping_lists l where l.family_id = f.id and l.name = 'הכנות ללידה'
  )
  returning id, created_by
),
v(n, checked, name) as (
  values
    (1, true,  'לידה · מסמכים מהלידה, כולל תיק מעקב הריון (1)'),
    (2, true,  'לידה · תעודות זהות (2)'),
    (3, false, 'לידה · שמן שקדים (בקבוק קטן 1)'),
    (4, false, 'לידה · מטען + מטען נייד (1 + 1, כבל ארוך)'),
    (5, true,  'לידה · רמקול (1)'),
    (6, true,  'לידה · נורות (2–3, על סוללות)'),
    (7, true,  'לידה · נשנושים (6–8 מנות)'),
    (8, true,  'לידה · טנס (1 + סוללות)'),
    (9, false, 'לידה · מים עם קש (בקבוק 1)'),
    (10, false, 'לידה · תמרים (10–20)'),
    (11, true,  'לידה · מגבת (1)'),
    (12, false, 'לידה · תיק רחצה (1)'),
    (13, false, 'לידה · תיק איפור (1 קטן)'),
    (14, true,  'לידה · גומיות וקליפסים (3 + 2)'),
    (15, true,  'לידה · כפכפים (זוג 1)'),
    (16, true,  'לידה · גרבים (2 זוגות)'),
    (17, false, 'לידה · משהו חם (1)'),
    (18, false, 'לידה · מניפה / מאוורר (1)'),
    (19, true,  'לידה · מי קוקוס (2–3)'),
    (20, true,  'לידה · כיסוי עיניים (1)'),
    (21, true,  'אשפוז · פיג''מות (2–3, עם פתח להנקה)'),
    (22, false, 'אשפוז · תחתונים סופגים (10–12)'),
    (23, false, 'אשפוז · פדים (2 חבילות)'),
    (24, false, 'אשפוז · קרחונים (4–6)'),
    (25, true,  'אשפוז · מגבות (2)'),
    (26, false, 'אשפוז · גרביים (3 זוגות)'),
    (27, true,  'אשפוז · בגדים לשחרור (סט 1)'),
    (28, true,  'אשפוז · מברשות שיניים (2)'),
    (29, true,  'אשפוז · משחת שיניים (1)'),
    (30, true,  'אשפוז · שמפו, מרכך, סבון (1 מכל אחד)'),
    (31, true,  'אשפוז · מגבונים (חבילה 1)'),
    (32, true,  'אשפוז · דאודורנט (1)'),
    (33, true,  'אשפוז · קרם גוף (1)'),
    (34, true,  'אשפוז · מברשת שיער (1)'),
    (35, true,  'אשפוז · רפידות הנקה (חבילה 1)'),
    (36, true,  'אשפוז · משחה לפטמות (1)'),
    (37, true,  'אשפוז · חזיות הנקה (2)'),
    (38, true,  'אשפוז · רפידות טיפוליות (חבילה 1)'),
    (39, false, 'אשפוז · בקבוק פרי (1)'),
    (40, true,  'אשפוז · ספריי חיטוי (1)'),
    (41, false, 'מלווה · תחתונים (3)'),
    (42, false, 'מלווה · גרביים (3 זוגות)'),
    (43, false, 'מלווה · חולצות (3)'),
    (44, false, 'מלווה · מכנסיים נוחים (2)'),
    (45, false, 'מלווה · קפוצ''ון (1)'),
    (46, false, 'מלווה · בגדי שינה (סט 1)'),
    (47, false, 'מלווה · כפכפים (זוג 1)'),
    (48, false, 'מלווה · מגבת (1)'),
    (49, false, 'מלווה · דאודורנט (1)'),
    (50, false, 'מלווה · תרופות קבועות (ל־4 ימים)'),
    (51, false, 'מלווה · משקפיים או עדשות (אם רלוונטי)'),
    (52, false, 'מלווה · כרטיס אשראי ומזומן'),
    (53, false, 'מלווה · אוכל (2–3 מנות)'),
    (54, false, 'מלווה · בקבוק מים (1)'),
    (55, false, 'מלווה · כרית ושמיכה דקה (1 מכל אחד)'),
    (56, true,  'תינוק · מוצצים (2)'),
    (57, true,  'תינוק · סטים לבגדים (2)'),
    (58, true,  'תינוק · משחת החתלה (1)'),
    (59, true,  'תינוק · כובע (1–2)'),
    (60, true,  'תינוק · טטרות (3)'),
    (61, true,  'תינוק · שמיכה (1)'),
    (62, false, 'תינוק · עגלה (1)'),
    (63, false, 'תינוק · כיסא בטיחות (1, להתקין מראש)'),
    (64, false, 'תינוק · בקבוק (1)'),
    (65, false, 'תינוק · משאבה (1)'),
    (66, false, 'תינוק · משטח החתלה (1 רגיל + חבילה חד־פעמיים)')
)
-- Items are shown in the order they were created, so each gets its own time.
insert into public.shopping_items (list_id, user_id, name, checked, created_at)
select l.id, l.created_by, v.name || chr(8207), v.checked, now() + v.n * interval '1 millisecond'
from new_list l
cross join v;
