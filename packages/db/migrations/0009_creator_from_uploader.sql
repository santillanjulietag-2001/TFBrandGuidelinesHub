UPDATE assets
SET creator = created_by
WHERE creator = '' AND created_by != '';
