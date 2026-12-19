export const hallBookingTimeSlots = [
  { id: 'morning', label: 'Morning', start: '09:00', end: '14:00' },
  { id: 'evening', label: 'Evening', start: '14:00', end: '18:00' },
  { id: 'fullday', label: 'Full Day', start: '09:00', end: '18:00' },
] as const;

export function findHallBookingTimeSlot(start: string | null, end: string | null) {
  return hallBookingTimeSlots.find((slot) => slot.start === start?.slice(0, 5) && slot.end === end?.slice(0, 5));
}
