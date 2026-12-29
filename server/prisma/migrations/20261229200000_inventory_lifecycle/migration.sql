BEGIN;

-- Synchronize changes to physical capacity with selection, even from the
-- maintenance and housekeeping workflows. An FK check alone is insufficient.
CREATE FUNCTION kc_lock_property() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  IF TG_TABLE_NAME = 'SeasonalRate' THEN
    SELECT "hotelId" INTO property_id FROM "RoomCategory"
      WHERE id = CASE WHEN TG_OP='DELETE' THEN OLD."categoryId" ELSE NEW."categoryId" END;
  ELSE
    property_id := CASE WHEN TG_OP='DELETE' THEN OLD."hotelId" ELSE NEW."hotelId" END;
  END IF;
  PERFORM 1 FROM "Hotel" WHERE id=property_id FOR UPDATE;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_room_lock BEFORE INSERT OR UPDATE OR DELETE ON "HotelRoom"
  FOR EACH ROW EXECUTE FUNCTION kc_lock_property();
CREATE TRIGGER kc_category_lock BEFORE INSERT OR UPDATE OR DELETE ON "RoomCategory"
  FOR EACH ROW EXECUTE FUNCTION kc_lock_property();
CREATE TRIGGER kc_season_lock BEFORE INSERT OR UPDATE OR DELETE ON "SeasonalRate"
  FOR EACH ROW EXECUTE FUNCTION kc_lock_property();

-- FK cascades must not strand active commitments or remove their counters.
CREATE FUNCTION kc_preserve_inventory() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kind text := CASE WHEN TG_TABLE_NAME='VendorListing' THEN 'LISTING' ELSE upper(TG_TABLE_NAME) END;
  today timestamp := date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Kolkata');
BEGIN
  IF EXISTS (SELECT FROM "RateHold" h WHERE h."itemId"=OLD.id AND h."entityType"=kind
             AND (h.status='ACTIVE' OR (h.status='CONVERTED' AND h."endDate">today)))
     OR (kind='HOTEL' AND EXISTS (SELECT FROM "HotelReservation" s WHERE s."hotelId"=OLD.id
         AND s.status NOT IN ('Cancelled','Rejected','Completed','Checked-Out')))
     OR (kind='CAB' AND EXISTS (SELECT FROM "CabReservation" t WHERE t."cabId"=OLD.id
         AND t.status IN ('PENDING_DISPATCH','ALLOCATED','DISPATCHED','ON_TRIP','IN_PROGRESS','AT_PICKUP'))) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: cancel outstanding commitments before deleting this resource';
  END IF;
  RETURN OLD;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Hotel','Cab','VendorListing','Package'] LOOP
    EXECUTE format('CREATE TRIGGER kc_preserve_inventory BEFORE DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION kc_preserve_inventory()',t);
  END LOOP;
END $$;

CREATE FUNCTION kc_vehicle_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.capacity < OLD.capacity OR NEW."driverProfileId" IS DISTINCT FROM OLD."driverProfileId") AND
     (EXISTS (SELECT FROM "RateHold" h WHERE h."cabId"=NEW.id AND h.status='ACTIVE'
        AND h."expiresAt">clock_timestamp() AT TIME ZONE 'UTC'
        AND (coalesce(h."partySize",1)>NEW.capacity OR h."driverProfileId" IS DISTINCT FROM NEW."driverProfileId"))
      OR EXISTS (SELECT FROM "CabReservation" r WHERE r."cabId"=NEW.id
        AND r.status IN ('PENDING_DISPATCH','ALLOCATED','DISPATCHED','ON_TRIP','IN_PROGRESS','AT_PICKUP')
        AND (r."travelersCount">NEW.capacity OR NEW."driverProfileId" IS DISTINCT FROM OLD."driverProfileId"))) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: vehicle already committed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_vehicle_change BEFORE UPDATE OF capacity,"driverProfileId" ON "Cab"
  FOR EACH ROW EXECUTE FUNCTION kc_vehicle_change();

-- Fleet maintenance uses inclusive calendar endpoints in the legacy desk.
-- Normalize its existing JSON records in one place for dispatch and search.
CREATE FUNCTION kc_fleet_blocks() RETURNS TABLE(vehicle text, first_day text, last_day text)
LANGUAGE sql STABLE AS $$
  SELECT c.id, left(block->>'startDate',10), left(block->>'endDate',10)
  FROM "SiteContent" s
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.content->'manualBlockings')='array'
    THEN s.content->'manualBlockings' ELSE '[]'::jsonb END) block
  JOIN "Cab" c ON c.id=block->>'cabId'
  WHERE s."sectionKey"='fleet_operations' AND
    coalesce(s."organizationId",'kc-primary-dmc')=coalesce(c."organizationId",'kc-primary-dmc')
$$;

CREATE FUNCTION kc_fleet_calendar_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  first_day timestamp := date_trunc('day',NEW."startDate" + interval '5:30');
  last_day timestamp := CASE WHEN NEW."endDate" > NEW."startDate"
    THEN date_trunc('day',NEW."endDate" + interval '5:30' - interval '1 millisecond') ELSE first_day END;
  coverage integer;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.status IN ('CANCELLED','EXPIRED','SEARCHING','OFFERED') OR
     (OLD."cabId",OLD."startDate",OLD."endDate") IS DISTINCT FROM (NEW."cabId",NEW."startDate",NEW."endDate"))
     AND EXISTS (SELECT FROM "RateHold" WHERE "reservationId"=NEW.id AND status='CONVERTED') THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: cancel the linked inventory reservation first';
  END IF;
  IF NEW."cabId" IS NULL OR NEW.status NOT IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')
    THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.status IN ('ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS')
     AND (OLD."cabId",OLD."startDate",OLD."endDate",OLD."driverProfileId",OLD."travelersCount")
         IS NOT DISTINCT FROM (NEW."cabId",NEW."startDate",NEW."endDate",NEW."driverProfileId",NEW."travelersCount")
    THEN RETURN NEW; END IF;
  -- kc_dispatch_capacity already owns the cab and driver locks.
  SELECT count(*) INTO coverage FROM "InventoryAllotment" a
    WHERE a."cabId"=NEW."cabId" AND a."allotmentDate" BETWEEN first_day AND last_day;
  IF last_day-first_day >= interval '60 days' OR last_day<first_day OR
     (coverage>0 AND coverage<>last_day::date-first_day::date+1) OR
     (last_day>first_day AND EXISTS(SELECT FROM "Cab" WHERE id=NEW."cabId" AND NOT "multiDayAvailable")) OR
     EXISTS (SELECT FROM "InventoryAllotment" a WHERE a."cabId"=NEW."cabId" AND a."allotmentDate" BETWEEN first_day AND last_day
       AND (NEW."travelersCount"<a."minOccupancy" OR NEW."travelersCount">a."maxOccupancy")) OR
     EXISTS (SELECT FROM kc_fleet_blocks() AS b(vehicle,blocked_from,blocked_through) WHERE b.vehicle=NEW."cabId"
       AND b.blocked_from<=to_char(last_day,'YYYY-MM-DD') AND b.blocked_through>=to_char(first_day,'YYYY-MM-DD')) THEN
    RAISE EXCEPTION 'INVENTORY_CONFLICT: fleet calendar unavailable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kc_fleet_calendar BEFORE INSERT OR UPDATE ON "CabReservation"
  FOR EACH ROW EXECUTE FUNCTION kc_fleet_calendar_guard();

-- Additional invalidations for the buying agency and all other vehicles
-- affected by an assigned driver's availability, including old assignments.
CREATE FUNCTION kc_related_inventory_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rec jsonb;
  previous jsonb;
  driver text;
  affected record;
  tenant text;
BEGIN
  rec := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  previous := CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END;
  IF TG_TABLE_NAME='RateHold' AND rec->>'buyerOrgId' IS NOT NULL AND rec->>'buyerOrgId' IS DISTINCT FROM rec->>'supplierOrgId' THEN
    tenant := rec->>'buyerOrgId';
    PERFORM pg_advisory_xact_lock(hashtextextended('inventory-events:'||tenant,0));
    INSERT INTO "InventoryChange" ("organizationId","entityType","itemId","transactionId")
      VALUES(tenant,rec->>'entityType',rec->>'itemId',txid_current()) ON CONFLICT DO NOTHING;
  END IF;
  IF TG_TABLE_NAME='DriverProfile' AND TG_OP='UPDATE' AND
     (rec->>'status',rec->>'approvalStatus',rec->>'activeVehicleId') IS NOT DISTINCT FROM
     (previous->>'status',previous->>'approvalStatus',previous->>'activeVehicleId') THEN RETURN NULL; END IF;
  driver := CASE WHEN TG_TABLE_NAME='DriverProfile' THEN rec->>'id' ELSE rec->>'driverProfileId' END;
  FOR affected IN SELECT id,coalesce("organizationId",'kc-primary-dmc') AS org FROM "Cab"
    WHERE "driverProfileId" IN (driver,previous->>'driverProfileId') OR id=previous->>'cabId'
    ORDER BY org,id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('inventory-events:'||affected.org,0));
    INSERT INTO "InventoryChange" ("organizationId","entityType","itemId","transactionId")
      VALUES(affected.org,'CAB',affected.id,txid_current()) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER kc_related_journal AFTER INSERT OR UPDATE OR DELETE ON "DriverProfile"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_related_inventory_change();
CREATE CONSTRAINT TRIGGER kc_related_journal AFTER INSERT OR UPDATE OR DELETE ON "RateHold"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_related_inventory_change();
CREATE CONSTRAINT TRIGGER kc_related_journal AFTER INSERT OR UPDATE OR DELETE ON "CabReservation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kc_related_inventory_change();
COMMIT;
