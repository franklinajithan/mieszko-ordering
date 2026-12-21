export type BookingOutcome="unknown"|"confirmed"|"not_found";
export function bookingTransition(previous:BookingOutcome|null,next:BookingOutcome){
  if(previous==="confirmed")return false;
  if(next==="not_found")return previous==="unknown";
  if(next==="unknown")return previous===null||previous==="not_found";
  return next==="confirmed";
}
