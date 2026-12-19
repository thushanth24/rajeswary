import { describe, it, expect, beforeEach, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addMonths, format, setDate } from "date-fns";

vi.mock("@/integrations/supabase/client", async () => {
  const { supabaseMock } = await import("@/test/supabase-mock");
  return { supabase: supabaseMock };
});

import {
  resetSupabaseMock,
  setTableData,
  writeLog,
} from "@/test/supabase-mock";
import { renderWithProviders } from "@/test/test-utils";
import Booking from "./Booking";

const dbHall = {
  id: "hall-uuid-1",
  slug: "chelva-mahal",
  name: "Chelva Mahal",
  image_url: null,
  capacity_min: 300,
  capacity_max: 800,
  description: "A grand hall",
  short_description: "Grand hall",
  features: ["Stage"],
  event_types: ["Wedding"],
  price_range: "₹1,00,000",
  has_ac: true,
  has_parking: true,
  has_dining: true,
  has_stage: true,
  has_power_backup: true,
  has_bride_room: true,
  has_groom_room: true,
  washrooms_count: 4,
  is_active: true,
};

const sections = [
  { id: "aambal", name: "Aambal Aranku", hall_id: dbHall.id, is_active: true, capacity_min: 300, capacity_max: 450 },
  { id: "malligai", name: "Malligai Aranku", hall_id: dbHall.id, is_active: true, capacity_min: 300, capacity_max: 800 },
];

beforeEach(() => {
  resetSupabaseMock();
  setTableData({
    halls: [dbHall],
    hall_sections: [],
    bookings: [],
    hall_closed_dates: [],
  });
});

/** Picks a day in next month's calendar, defaulting to the last selectable day. */
async function pickFutureDate(user: ReturnType<typeof userEvent.setup>, day?: number) {
  const dateButton = screen.getByRole("button", { name: /pick a date|choose/i });
  await user.click(dateButton);

  // move to next month so a selectable day always exists regardless of today's date
  await screen.findByRole("grid");
  await user.click(
    screen.getAllByRole("button", { name: /next month/i }).slice(-1)[0]
  );
  const grid = await screen.findByRole("grid");
  const dayButtons = within(grid)
    .getAllByRole("gridcell")
    .flatMap((cell) =>
      cell.tagName === "BUTTON"
        ? [cell as HTMLButtonElement]
        : Array.from(cell.querySelectorAll("button"))
    )
    .filter((b) => !b.disabled && /^\d+$/.test(b.textContent?.trim() ?? ""));
  const dayButton = day === undefined
    ? dayButtons[dayButtons.length - 1]
    : dayButtons.find((button) => button.textContent?.trim() === String(day));
  expect(dayButton).toBeDefined();
  await user.click(dayButton!);
}

async function selectTimeSlot(
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp
) {
  const trigger = screen.getByRole("combobox");
  await user.click(trigger);
  const option = await screen.findByRole("option", { name: label });
  await user.click(option);
}

describe("Booking page — step 1 (hall selection)", () => {
  it("renders the hall list", async () => {
    renderWithProviders(<Booking />, { route: "/booking", path: "/booking" });
    await waitFor(() =>
      expect(screen.getAllByText("Chelva Mahal").length).toBeGreaterThan(0)
    );
    expect(screen.getByText(/select a mandapam/i)).toBeInTheDocument();
  });

  it("keeps Next disabled until a hall is chosen", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Booking />, { route: "/booking", path: "/booking" });
    await waitFor(() =>
      expect(screen.getAllByText("Chelva Mahal").length).toBeGreaterThan(0)
    );

    const nextButton = screen.getByRole("button", { name: /next/i });
    expect(nextButton).toBeDisabled();

    await user.click(screen.getByText("Chelva Mahal"));
    await waitFor(() => expect(nextButton).not.toBeDisabled());
  });

  it("starts on step 2 when a hall is preselected via URL", async () => {
    renderWithProviders(<Booking />, {
      route: "/booking?hall=chelva-mahal",
      path: "/booking",
    });
    // step 2 shows event types instead of the hall picker
    await waitFor(() =>
      expect(screen.getByText(/wedding ceremony/i)).toBeInTheDocument()
    );
    expect(screen.queryByText(/select a mandapam/i)).not.toBeInTheDocument();
  });

  it.each(["", "&section=unknown"])("requires a section for a direct multi-section hall link (%s)", async (sectionQuery) => {
    setTableData({ hall_sections: sections });
    const user = userEvent.setup();
    renderWithProviders(<Booking />, { route: `/booking?hall=${dbHall.slug}${sectionQuery}`, path: "/booking" });

    const section = await screen.findByRole("radio", { name: /Malligai Aranku/i });
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
    expect(screen.queryByText(/wedding ceremony/i)).not.toBeInTheDocument();

    await user.click(section);
    await user.click(screen.getByRole("button", { name: /next/i }));
    expect(await screen.findByText(/wedding ceremony/i)).toBeInTheDocument();
  });

  it("starts on step 2 when the link selects a valid section of the hall", async () => {
    setTableData({ hall_sections: sections });
    renderWithProviders(<Booking />, { route: `/booking?hall=${dbHall.slug}&section=malligai`, path: "/booking" });

    expect(await screen.findByText(/wedding ceremony/i)).toBeInTheDocument();
    expect(screen.getByText("Malligai Aranku")).toBeInTheDocument();
  });

  it("returns to hall selection when a booking link points outside the active hall list", async () => {
    renderWithProviders(<Booking />, { route: "/booking?hall=retired-hall", path: "/booking" });

    expect(await screen.findByText(/select a mandapam/i)).toBeInTheDocument();
    expect(screen.getByText(dbHall.name)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
  });
});

describe("Booking page — slot availability", () => {
  it("labels Full Day unavailable when the morning alone is booked", async () => {
    const user = userEvent.setup();
    setTableData({
      bookings: [{
        hall_id: dbHall.id,
        event_date: format(setDate(addMonths(new Date(), 1), 15), "yyyy-MM-dd"),
        event_start_time: "09:00:00",
        event_end_time: "14:00:00",
        section_id: null,
        status: "confirmed",
      }],
    });
    renderWithProviders(<Booking />, {
      route: "/booking?hall=chelva-mahal",
      path: "/booking",
    });

    await screen.findByText(/wedding ceremony/i);
    await pickFutureDate(user, 15);
    await user.click(screen.getByRole("combobox"));

    const fullDay = await screen.findByRole("option", { name: /^Full Day\s*Unavailable$/i });
    expect(fullDay).toHaveAttribute("data-disabled");
    expect(fullDay).toHaveClass("line-through");
    expect(screen.getByRole("option", { name: /^Morning\s*Booked$/i })).toHaveAttribute("data-disabled");
    expect(screen.getByRole("option", { name: /^Evening\s*✓\s*Available$/i })).not.toHaveAttribute("data-disabled");
  });
});

describe("Booking page — full happy path", () => {
  it.each([null, "malligai"])("inserts the booking with the expected section (%s)", async (sectionId) => {
    if (sectionId) setTableData({ hall_sections: sections });
    const user = userEvent.setup();
    renderWithProviders(<Booking />, {
      route: `/booking?hall=chelva-mahal${sectionId ? `&section=${sectionId}` : ""}`,
      path: "/booking",
    });

    // Step 2 — event details
    await waitFor(() =>
      expect(screen.getByText(/wedding ceremony/i)).toBeInTheDocument()
    );
    await user.click(screen.getByText(/wedding ceremony/i));
    await pickFutureDate(user);
    await selectTimeSlot(user, /morning/i);
    await user.type(screen.getByLabelText(/guest/i), "400");

    const nextButton = screen.getByRole("button", { name: /next/i });
    await waitFor(() => expect(nextButton).not.toBeDisabled());
    await user.click(nextButton);

    // Step 3 — contact details
    const nameInput = await screen.findByLabelText(/name/i);
    await user.type(nameInput, "Test Customer");
    await user.type(screen.getByLabelText(/phone/i), "0771234567");

    const submitButton = screen.getByRole("button", { name: /submit/i });
    await waitFor(() => expect(submitButton).not.toBeDisabled());
    await user.click(submitButton);

    // Booking row inserted with the right shape
    await waitFor(() => {
      const insert = writeLog.find(
        (w) => w.table === "bookings" && w.op === "insert"
      );
      expect(insert).toBeTruthy();
    });

    const insert = writeLog.find(
      (w) => w.table === "bookings" && w.op === "insert"
    )!;
    expect(insert.payload).toMatchObject({
      hall_id: "hall-uuid-1",
      section_id: sectionId,
      event_start_time: "09:00",
      event_end_time: "14:00",
      customer_name: "Test Customer",
      customer_phone: "0771234567",
      expected_guests: 400,
      status: "new",
      payment_status: "unpaid",
      is_manual_booking: false,
    });
    expect(insert.payload.reference_number).toMatch(/^CH-\d{4}-[A-Z2-9]{5}$/);

    // Success screen shows the reference
    await waitFor(() =>
      expect(
        screen.getAllByText(/^CH-\d{4}-[A-Z2-9]{5}$/).length
      ).toBeGreaterThan(0)
    );
  }, 30000);

  it("rejects an invalid phone number and does not insert", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Booking />, {
      route: "/booking?hall=chelva-mahal",
      path: "/booking",
    });

    await waitFor(() =>
      expect(screen.getByText(/wedding ceremony/i)).toBeInTheDocument()
    );
    await user.click(screen.getByText(/wedding ceremony/i));
    await pickFutureDate(user);
    await selectTimeSlot(user, /morning/i);
    await user.type(screen.getByLabelText(/guest/i), "400");
    await user.click(screen.getByRole("button", { name: /next/i }));

    const nameInput = await screen.findByLabelText(/name/i);
    await user.type(nameInput, "Test Customer");
    await user.type(screen.getByLabelText(/phone/i), "123"); // too short

    const submitButton = screen.getByRole("button", { name: /submit/i });
    await waitFor(() => expect(submitButton).not.toBeDisabled());
    await user.click(submitButton);

    // give the submit handler a tick, then confirm nothing was written
    await new Promise((r) => setTimeout(r, 50));
    expect(
      writeLog.find((w) => w.table === "bookings" && w.op === "insert")
    ).toBeUndefined();
  }, 30000);

  it("blocks submission when the slot was booked while filling the form", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Booking />, {
      route: "/booking?hall=chelva-mahal",
      path: "/booking",
    });

    await waitFor(() =>
      expect(screen.getByText(/wedding ceremony/i)).toBeInTheDocument()
    );
    await user.click(screen.getByText(/wedding ceremony/i));
    await pickFutureDate(user);
    await selectTimeSlot(user, /morning/i);
    await user.type(screen.getByLabelText(/guest/i), "400");
    await user.click(screen.getByRole("button", { name: /next/i }));

    const nameInput = await screen.findByLabelText(/name/i);
    await user.type(nameInput, "Test Customer");
    await user.type(screen.getByLabelText(/phone/i), "0771234567");

    // Someone books a conflicting fullday slot right before submission
    setTableData({
      bookings: [
        {
          id: "b1",
          section_id: null,
          event_start_time: "09:00",
          event_end_time: "18:00",
          event_date: "any",
          status: "confirmed",
        },
      ],
    });

    const submitButton = screen.getByRole("button", { name: /submit/i });
    await user.click(submitButton);

    // Bounced back to step 2 (event details visible again), nothing inserted
    await waitFor(() =>
      expect(screen.getByText(/wedding ceremony/i)).toBeInTheDocument()
    );
    expect(
      writeLog.find((w) => w.table === "bookings" && w.op === "insert")
    ).toBeUndefined();
  }, 30000);
});
