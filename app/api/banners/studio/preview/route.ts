// A separate endpoint prevents older servers from treating a preview as an upload.
import { POST as render } from "../route";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return render(request);
}
