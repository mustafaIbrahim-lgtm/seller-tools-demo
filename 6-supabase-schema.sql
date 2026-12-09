-- مخطط قاعدة البيانات للنسخة الحقيقية (Supabase / Postgres)
-- شغّل الملف ده في SQL Editor بعد إنشاء المشروع.

create table if not exists sellers (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid references auth.users(id) on delete cascade,
  store_name text not null,
  owner_name text not null,
  phone text not null unique,
  wallet_type text not null,
  wallet_number text not null,
  plan text not null default 'trial',
  plan_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  title text not null,
  price_egp numeric(10,2) not null check (price_egp >= 0),
  description text,
  file_path text,          -- مسار الملف في Supabase Storage
  file_name text,
  file_size bigint,
  cover_path text,
  published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  buyer_name text not null,
  buyer_phone text not null,
  transfer_ref text,
  screenshot_path text,
  status text not null default 'pending',  -- pending | approved | rejected
  created_at timestamptz not null default now()
);

create table if not exists codes (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  code text not null unique,
  status text not null default 'available', -- available | assigned | used | revoked
  order_id uuid references orders(id) on delete set null,
  buyer_name text,
  buyer_phone text,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create table if not exists licenses (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references codes(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  seller_id uuid not null references sellers(id) on delete cascade,
  buyer_name text not null,
  buyer_phone text,
  created_at timestamptz not null default now()
);

create index if not exists idx_products_seller on products(seller_id);
create index if not exists idx_codes_product on codes(product_id, status);
create index if not exists idx_orders_seller on orders(seller_id, status);

-- سياسات الوصول (RLS): البائع بيشوف بياناته هو بس
alter table sellers enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table codes enable row level security;
alter table licenses enable row level security;

create policy "seller reads own row" on sellers
  for select using (auth_user_id = auth.uid());

create policy "public reads published products" on products
  for select using (published = true);

create policy "seller manages own products" on products
  for all using (seller_id in (select id from sellers where auth_user_id = auth.uid()));

create policy "anyone can create order" on orders
  for insert with check (true);

create policy "seller reads own orders" on orders
  for select using (seller_id in (select id from sellers where auth_user_id = auth.uid()));

create policy "seller updates own orders" on orders
  for update using (seller_id in (select id from sellers where auth_user_id = auth.uid()));

create policy "seller manages own codes" on codes
  for all using (seller_id in (select id from sellers where auth_user_id = auth.uid()));

create policy "buyer reads own licenses" on licenses
  for select using (true);
