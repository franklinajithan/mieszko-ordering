import {it,expect} from "vitest";
import {bookingTransition} from "./booking-evidence-model";
it("requires observed absence before recording another uncertain outcome and never duplicates confirmed booking",()=>{
  expect(bookingTransition(null,"unknown")).toBe(true);
  expect(bookingTransition("unknown","unknown")).toBe(false);
  expect(bookingTransition("unknown","not_found")).toBe(true);
  expect(bookingTransition("unknown","confirmed")).toBe(true);
  expect(bookingTransition("not_found","unknown")).toBe(true);
  for(const event of ["unknown","confirmed","not_found"] as const)expect(bookingTransition("confirmed",event)).toBe(false);
  expect(bookingTransition(null,"not_found")).toBe(false);
});
