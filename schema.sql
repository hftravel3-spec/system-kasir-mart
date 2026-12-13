-- Jalankan di Supabase > SQL Editor
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  name text, role text default 'kasir'
);
create table products (
  id bigint generated always as identity primary key,
  barcode text unique not null,
  name text not null,
  category text,
  price numeric(12,0) not null check (price >= 0),
  stock int not null default 0 check (stock >= 0)
);
create table transactions (
  id bigint generated always as identity primary key,
  invoice_no text unique not null,
  cashier_id uuid default auth.uid(),
  total numeric(12,0) default 0,
  tax numeric(12,0) default 0,
  paid numeric(12,0) default 0,
  change numeric(12,0) default 0,
  method text default 'tunai',
  created_at timestamptz default now()
);
create table transaction_items (
  id bigint generated always as identity primary key,
  transaction_id bigint references transactions on delete cascade,
  product_id bigint references products,
  name text, price numeric(12,0), qty int, subtotal numeric(12,0)
);

alter table profiles enable row level security;
alter table products enable row level security;
alter table transactions enable row level security;
alter table transaction_items enable row level security;

create policy "baca profil" on profiles for select to authenticated using (true);
create policy "baca produk" on products for select to authenticated using (true);
create policy "kelola produk" on products for all to authenticated using (true) with check (true);
create policy "baca transaksi" on transactions for select to authenticated using (true);
create policy "baca item" on transaction_items for select to authenticated using (true);
-- Insert transaksi hanya lewat fungsi checkout (security definer).
-- Produksi: batasi "kelola produk" untuk role admin via profiles.role.

create or replace function checkout(p_items jsonb, p_paid numeric, p_method text default 'tunai')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; prod products%rowtype; tid bigint; inv text;
  sum_total numeric := 0; sub numeric;
begin
  inv := 'INV' || to_char(now() at time zone 'Asia/Jakarta','YYMMDDHH24MISS') || floor(random()*90+10)::int;
  insert into transactions(invoice_no, method) values (inv, p_method) returning id into tid;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prod from products where id = (it->>'id')::bigint for update;
    if not found then raise exception 'Produk tidak ditemukan'; end if;
    if prod.stock < (it->>'qty')::int then
      raise exception 'Stok % tidak cukup (sisa %)', prod.name, prod.stock;
    end if;
    sub := prod.price * (it->>'qty')::int;
    sum_total := sum_total + sub;
    insert into transaction_items(transaction_id, product_id, name, price, qty, subtotal)
      values (tid, prod.id, prod.name, prod.price, (it->>'qty')::int, sub);
    update products set stock = stock - (it->>'qty')::int where id = prod.id;
  end loop;
  if p_paid < sum_total then raise exception 'Uang bayar kurang'; end if;
  update transactions set total = sum_total, tax = round(sum_total*11/111),
    paid = p_paid, change = p_paid - sum_total where id = tid;
  return jsonb_build_object('id', tid, 'invoice_no', inv, 'total', sum_total, 'change', p_paid - sum_total);
end $$;

-- Data contoh
insert into products(barcode,name,category,price,stock) values
('8999999001','Indomie Goreng','Makanan',3500,100),
('8999999002','Aqua 600ml','Minuman',4000,80),
('8999999003','Teh Pucuk 350ml','Minuman',4500,60),
('8999999004','Roti Tawar Sari Roti','Makanan',16500,25),
('8999999005','Sabun Lifebuoy','Kebutuhan Rumah',5500,40);
