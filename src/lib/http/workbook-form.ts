import { DeliveryInputError } from "@/lib/deliveries/upload";

export async function readWorkbookForm(request: Request, requestLimit: number, limitMessage: string) {
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) throw new DeliveryInputError("Choose a workbook first.");
  const reader = request.body?.getReader();
  if (!reader) throw new DeliveryInputError("Choose a workbook first.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > requestLimit) {
      await reader.cancel();
      throw new DeliveryInputError(limitMessage);
    }
    chunks.push(value);
  }
  try {
    return await new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new DeliveryInputError("The workbook upload could not be read.");
  }
}
