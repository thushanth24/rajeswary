CREATE SCHEMA booking_private;
REVOKE ALL ON SCHEMA booking_private FROM PUBLIC;

CREATE TABLE booking_private.hall_booking_dates (
  hall_id uuid NOT NULL REFERENCES public.halls(id) ON DELETE CASCADE,
  event_date date NOT NULL,
  PRIMARY KEY (hall_id, event_date)
);

CREATE INDEX bookings_reserved_hall_date_idx
ON public.bookings (hall_id, event_date)
WHERE status IN ('confirmed', 'completed');

CREATE FUNCTION booking_private.enforce_hall_booking_availability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status NOT IN ('confirmed', 'completed') THEN
    RETURN NULL;
  END IF;

  -- Existing conflicts can be resolved without blocking unrelated edits or completion.
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('confirmed', 'completed') AND
       ROW(OLD.hall_id, OLD.section_id, OLD.event_date, OLD.event_start_time, OLD.event_end_time)
       IS NOT DISTINCT FROM
       ROW(NEW.hall_id, NEW.section_id, NEW.event_date, NEW.event_start_time, NEW.event_end_time) THEN
      RETURN NULL;
    END IF;
  END IF;

  IF NEW.event_end_time <= NEW.event_start_time THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'The booking end time must be after the start time.';
  END IF;

  -- Serialize reservations for the whole hall and date, including whole-hall bookings.
  -- Writing the row also prevents stale snapshots from passing at higher isolation levels.
  INSERT INTO booking_private.hall_booking_dates (hall_id, event_date)
  VALUES (NEW.hall_id, NEW.event_date)
  ON CONFLICT (hall_id, event_date) DO UPDATE SET event_date = EXCLUDED.event_date;

  IF EXISTS (
    SELECT 1
    FROM public.bookings AS existing
    WHERE existing.id <> NEW.id
      AND existing.hall_id = NEW.hall_id
      AND existing.event_date = NEW.event_date
      AND existing.status IN ('confirmed', 'completed')
      AND (
        existing.section_id IS NULL OR NEW.section_id IS NULL OR existing.section_id = NEW.section_id
      )
      AND (
        -- Legacy bookings with incomplete or invalid times block the full event date.
        existing.event_start_time IS NULL OR existing.event_end_time IS NULL
        OR existing.event_end_time <= existing.event_start_time
        OR NEW.event_start_time IS NULL OR NEW.event_end_time IS NULL
        OR (existing.event_start_time < NEW.event_end_time AND NEW.event_start_time < existing.event_end_time)
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23P01',
      MESSAGE = 'This time overlaps a confirmed or completed booking for the hall or section. Choose another time or section.';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION booking_private.enforce_hall_booking_availability() FROM PUBLIC;

CREATE TRIGGER enforce_hall_booking_availability
AFTER INSERT OR UPDATE ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION booking_private.enforce_hall_booking_availability();
