import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";

/** The song's lyrics; data is null when there are none. Asked once per song. */
export function useLyrics(videoId: string | undefined) {
  return useQuery({
    queryKey: ["lyrics", videoId],
    queryFn: () => api.lyrics(videoId!),
    enabled: !!videoId,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1, // the server already retried a busy lyrics service once
  });
}
