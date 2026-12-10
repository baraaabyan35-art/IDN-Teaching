export type AccountFormResult =
  | { ok: true; form: FormData }
  | { ok: false; reason: "csrf" | "too-large" };

export async function readAccountFormResult(request: Request, maxBytes = 4096): Promise<AccountFormResult> {
  if (request.headers.get("origin") !== new URL(request.url).origin || !request.body) {
    return { ok: false, reason: "csrf" };
  }
  if (Number(request.headers.get("content-length")) > maxBytes) {
    return { ok: false, reason: "too-large" };
  }
  let size = 0;
  let tooLarge = false;
  try {
    const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maxBytes) {
          tooLarge = true;
          throw new Error("Form too large");
        }
        controller.enqueue(chunk);
      },
    }));
    return { ok: true, form: await new Response(limited, { headers: request.headers }).formData() };
  } catch {
    return { ok: false, reason: tooLarge ? "too-large" : "csrf" };
  }
}

export async function readAccountForm(request: Request, maxBytes = 4096) {
  const result = await readAccountFormResult(request, maxBytes);
  return result.ok ? result.form : null;
}

export function accountRedirect(location: string, cookie?: string) {
  const headers = new Headers({ Location: location });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
