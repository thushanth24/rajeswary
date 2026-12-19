CREATE FUNCTION booking_private.require_booking_section()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Let staff maintain legacy records without reassigning their hall or section.
    -- A pending booking still needs a section before it is confirmed.
    IF ROW(NEW.hall_id, NEW.section_id) IS NOT DISTINCT FROM ROW(OLD.hall_id, OLD.section_id)
      AND (NEW.status <> 'confirmed' OR NEW.status IS NOT DISTINCT FROM OLD.status) THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.section_id IS NOT NULL THEN
    PERFORM 1
    FROM public.hall_sections
    WHERE id = NEW.section_id AND hall_id = NEW.hall_id AND is_active = true
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Select an active section that belongs to this hall.';
    END IF;
  ELSIF EXISTS (
    SELECT 1
    FROM public.hall_sections
    WHERE hall_id = NEW.hall_id AND is_active = true
    LIMIT 1 OFFSET 1
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Select a section for this hall before saving or confirming the booking.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION booking_private.require_booking_section() FROM PUBLIC;

CREATE TRIGGER require_booking_section
BEFORE INSERT OR UPDATE OF hall_id, section_id, status ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION booking_private.require_booking_section();
