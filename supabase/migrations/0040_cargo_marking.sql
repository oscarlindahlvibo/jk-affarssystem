-- Godsmärkning per godsrad (skrivs ut i rutan "Godsmärkning" på fraktsedeln). Fylls i manuellt.
alter table cargo_items add column if not exists marking text;
