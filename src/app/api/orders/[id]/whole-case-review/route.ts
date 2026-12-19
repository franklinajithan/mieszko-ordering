import {z} from "zod";
import {apiError,apiOk,numericParam,parseJson,route} from "@/lib/api/http";
import {wholeCaseWorkbook,wholeCaseReviewEnabled} from "@/services/orders/whole-case-workbook";

export const POST=route(async(request,{params}:{params:Promise<{id:string}>})=>{
  if(!wholeCaseReviewEnabled())return apiError("Whole-case review is not enabled.",404);
  const orderId=await numericParam(params);
  if(orderId===null||orderId<1)return apiError("Invalid order.");
  const form=await parseJson(request,z.strictObject({sameBasis:z.literal(true)}));
  if(!form.ok)return form.response;
  return apiOk(await wholeCaseWorkbook(orderId));
});
