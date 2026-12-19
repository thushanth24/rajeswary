WITH retired_halls AS (
  UPDATE public.halls
  SET is_active = false
  WHERE slug IN ('karpaka-raajeshwariy-urumpirai', 'karpaka-raajeshwariygroups', 'urumpirai', 'emerald-garden')
     OR id = 'b3938423-dfa7-468c-ada1-a8e3791131e0'
  RETURNING id
)
UPDATE public.hall_gallery_albums
SET is_active = false
WHERE hall_id IN (SELECT id FROM retired_halls)
  AND is_active;

CREATE FUNCTION booking_private.require_active_booking_hall()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.hall_id IS NOT DISTINCT FROM OLD.hall_id THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM 1
  FROM public.halls
  WHERE id = NEW.hall_id AND is_active
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'This hall is no longer available for booking.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION booking_private.require_active_booking_hall() FROM PUBLIC;

CREATE TRIGGER require_active_booking_hall
BEFORE INSERT OR UPDATE OF hall_id ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION booking_private.require_active_booking_hall();
