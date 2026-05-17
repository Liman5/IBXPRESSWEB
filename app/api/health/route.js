export async function GET() {
  return Response.json({
    status: "ok",
    service: "ibxpress-next",
    timestamp: new Date().toISOString(),
  });
}
