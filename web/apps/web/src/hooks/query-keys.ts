/** TanStack Query cache keys, one per server resource. */
export enum QueryKey {
  Me = "me",
  Room = "room",
  Search = "search",
  Playlist = "playlist",
  Artist = "artist",
  ArtistSearch = "artist-search",
  Album = "album",
  Track = "track",
  Radio = "radio",
  Suggest = "suggest",
  Recap = "recap",
  Add = "add", // a mutation: every song this browser asked to add
  Mine = "mine", // the linked guest's own YouTube lists, asked of Google, not our server
}
