alter table public.catalog_staging add column if not exists proposed_base_unit text;
create or replace function public.sync_approved_catalog_item() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_role text; v_item_type text; v_item_name text; v_item_id uuid; v_item_code text; v_normalized text;
begin
 if new.review_status <> 'approved' or old.review_status='approved' then return new; end if;
 select p.role into v_role from public.profiles p where p.id=auth.uid() and p.facility_id=new.facility_id and p.active=true;
 if v_role is null or v_role not in ('admin','apoteker') then raise exception 'Hanya admin atau apoteker aktif pada fasilitas ini yang dapat menyetujui katalog.'; end if;
 if new.reviewer_id is distinct from auth.uid() then raise exception 'Identitas reviewer tidak sesuai dengan sesi pengguna.'; end if;
 if new.proposed_inventory_category not in ('obat','bmhp') then raise exception 'Kategori % belum dapat dimasukkan ke Master Inventaris. Pilih Obat atau BMHP.',new.proposed_inventory_category; end if;
 if nullif(btrim(new.normalized_item_name),'') is null or nullif(btrim(new.proposed_base_unit),'') is null then raise exception 'Nama standar dan satuan dasar wajib diisi sebelum persetujuan.'; end if;
 if new.proposed_inventory_category='obat' and (nullif(btrim(new.generic_name),'') is null or nullif(btrim(new.ingredient_text),'') is null or nullif(btrim(new.strength),'') is null or nullif(btrim(new.dosage_form),'') is null or nullif(btrim(new.route_of_administration),'') is null) then raise exception 'Data obat belum lengkap: generik, komposisi, kekuatan, bentuk sediaan, dan rute wajib diisi.'; end if;
 if new.fornas_status in ('belum_diverifikasi','perlu_klarifikasi') then raise exception 'Status Fornas harus diverifikasi sebelum item disetujui.'; end if;
 v_item_type:=new.proposed_inventory_category; v_item_name:=btrim(new.normalized_item_name); v_normalized:=lower(regexp_replace(btrim(v_item_name),'[^[:alnum:]]+',' ','g'));
 perform pg_advisory_xact_lock(hashtextextended(new.facility_id::text||'|'||v_item_type||'|'||v_normalized||'|'||lower(coalesce(new.strength,'')),0));
 if new.linked_inventory_item_id is not null then select id into v_item_id from public.inventory_items where id=new.linked_inventory_item_id and facility_id=new.facility_id; end if;
 if v_item_id is null then select id into v_item_id from public.inventory_items i where i.facility_id=new.facility_id and i.item_type=v_item_type and lower(regexp_replace(btrim(i.item_name),'[^[:alnum:]]+',' ','g'))=v_normalized and lower(coalesce(btrim(i.strength),''))=lower(coalesce(btrim(new.strength),'')) order by i.created_at limit 1; end if;
 if v_item_id is null then
  v_item_code:=nullif(btrim(new.source_item_code),'');
  if v_item_code is not null and exists(select 1 from public.inventory_items where facility_id=new.facility_id and item_code=v_item_code) then v_item_code:=null; end if;
  insert into public.inventory_items(facility_id,item_code,item_name,item_type,dosage_form,strength,base_unit,is_active,catalog_origin,generic_name,brand_name,route_of_administration,therapeutic_class,item_attributes)
  values(new.facility_id,v_item_code,v_item_name,v_item_type,nullif(btrim(new.dosage_form),''),nullif(btrim(new.strength),''),btrim(new.proposed_base_unit),true,'local',nullif(btrim(new.generic_name),''),null,nullif(btrim(new.route_of_administration),''),nullif(btrim(new.proposed_therapeutic_class),''),jsonb_build_object('ingredient_text',nullif(btrim(new.ingredient_text),''),'therapeutic_subclass',nullif(btrim(new.proposed_therapeutic_subclass),''),'fornas_status',new.fornas_status,'catalog_staging_id',new.id,'source_item_code',new.source_item_code)) returning id into v_item_id;
 end if;
 if lower(btrim(new.raw_item_name))<>lower(btrim(v_item_name)) then
  insert into public.item_aliases(facility_id,item_id,alias_name,normalized_alias,alias_source,is_verified) values(new.facility_id,v_item_id,btrim(new.raw_item_name),lower(regexp_replace(btrim(new.raw_item_name),'[^[:alnum:]]+',' ','g')),'sbbk',true) on conflict do nothing;
 end if;
 new.linked_inventory_item_id:=v_item_id; return new;
end; $$;
drop trigger if exists trg_sync_approved_catalog_item on public.catalog_staging;
create trigger trg_sync_approved_catalog_item before update of review_status on public.catalog_staging for each row when(new.review_status='approved' and old.review_status is distinct from new.review_status) execute function public.sync_approved_catalog_item();
comment on function public.sync_approved_catalog_item() is 'Creates or links a facility-scoped inventory item transactionally when an authorized reviewer approves a catalog row. Does not create stock or batches.';
