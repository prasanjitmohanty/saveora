"use server";

// Feed Source operations. Each action authorises the operator on the server.
import { revalidatePath } from "next/cache";
import { pauseFeedSource, resumeFeedSource, UnknownFeedSourceError } from "@/modules/ingestion";
import { actorFor } from "../_lib/actor";
import { failed, succeeded, type FormState } from "../_lib/form-state";
import { requireEditor } from "../_lib/require-editor";

async function operate(
  sourceKey: string,
  formData: FormData,
  change: typeof pauseFeedSource,
  notice: string,
): Promise<FormState> {
  const editor = await requireEditor("ingestion:operate");
  try {
    await change(sourceKey, actorFor(editor));
  } catch (error) {
    if (error instanceof UnknownFeedSourceError) {
      return failed(formData, { source: "This Feed Source is no longer registered in configuration" });
    }
    throw error;
  }
  revalidatePath("/editor/ingestion", "layout");
  return succeeded(notice);
}

export async function pauseFeedSourceAction(sourceKey: string, _state: FormState, formData: FormData) {
  const notice = "Feed Source paused. Import Runs won’t start until it is resumed.";
  return operate(sourceKey, formData, pauseFeedSource, notice);
}

export async function resumeFeedSourceAction(sourceKey: string, _state: FormState, formData: FormData) {
  const notice = "Feed Source resumed. The next scheduled Import Run will start.";
  return operate(sourceKey, formData, resumeFeedSource, notice);
}
