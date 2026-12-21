import "server-only";
import {sheetsProfiles} from "./payment-book-sheets";
export function configuredSheetProfiles(){
  if(process.env.MRMS_PAYMENT_BOOK_SHEETS_ENABLED!=="1"||!process.env.MRMS_PAYMENT_BOOK_SHEETS_ACCESS_TOKEN)return [];
  try{return sheetsProfiles(process.env.MRMS_PAYMENT_BOOK_SHEETS_PROFILES??"[]");}catch{return [];}
}
