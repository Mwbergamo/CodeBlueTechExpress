/* Connection points for the live systems. Leave a value null to run in demo
   mode (sample inventory, made-up booked times, forms that do not send).
   Fill these in when the server endpoints exist. */
window.TE_CONFIG = {
  // GET -> JSON array of { id, mfg, name, brand, category, description, price, qty, images: [up to 5 urls] }
  // The items marked "On website" in the Schedule Manager's Inventory tab. qty is what a customer can
  // still hold right now (on hand minus active 48 hour holds).
  inventoryUrl: '/api/inventory.php',
  // POST JSON { itemId, mfg, qty, firstName, lastName, email, phone, address } -> { ok, expires, emailed }
  // Places a 48 hour pickup hold and emails the customer.
  holdUrl: '/api/hold.php',
  // GET ?from=YYYY-MM-DD&to=YYYY-MM-DD -> JSON array of booked start times, ISO strings
  availabilityUrl: '/api/availability.php',
  // POST JSON { start, reason, name, address, phone, email } -> { ok: true }
  appointmentUrl: '/api/appointments.php',
  // POST JSON { firstName, lastName, business, phone, email, reason } -> { ok: true }
  contactUrl: '/api/contact.php',
  // Schedule Manager (staff console). Leave null for the demo console.
  // GET -> state JSON; POST -> actions. Needs ~/te-private/config.php on the server.
  managerUrl: '/api/manager.php',
  // Customer rate sheet page (/rate-sheet/): GET ?t=TOKEN, POST the signed form.
  ratesheetUrl: '/api/ratesheet.php'
};
