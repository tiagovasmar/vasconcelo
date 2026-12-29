/** Destino del pie de cada página: con internet, tocarlo abre el catálogo para pedir. */
const ORDER_URL = "https://vasconcelo.shop/mayorista-directo?utm_source=catalogo&utm_medium=pdf";

/** PDF con las mismas láminas (PNG o JPG) y marcas de agua, cargado solo cuando se solicita. Las fotos van adentro: se abre sin internet. */
export async function catalogPdf(blobs: Blob[], generatedAt: number): Promise<Blob> {
  if (!blobs.length) throw new Error("No hay láminas para exportar.");
  const { PDFDocument, PDFString } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle("Vasconcelo TCG - Catálogo mayorista");
  pdf.setAuthor("Vasconcelo TCG");
  pdf.setCreationDate(new Date(generatedAt));
  for (const blob of blobs) {
    const data = await blob.arrayBuffer();
    const image = blob.type === "image/jpeg" ? await pdf.embedJpg(data) : await pdf.embedPng(data);
    const width = 540, height = width * image.height / image.width;
    const page = pdf.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
    page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [20, 4, width - 20, 30], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(ORDER_URL) } })));
  }
  const bytes = await pdf.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
