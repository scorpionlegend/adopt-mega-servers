import { useState } from "react";
import { apiBase } from "../lib/api";
import { initials } from "../lib/format";
import type { Role } from "../lib/types";

// Mirrors the website's ProfileAvatar: the site serves
// /api/profile-pictures/{userId}?v={avatarVersion} behind a session, so the
// worker proxies it and the token rides in the query string because an <img>
// cannot send an Authorization header.
export function Avatar({
  userId,
  avatarVersion,
  name,
  role,
  token,
  className = "",
}: {
  userId?: string;
  avatarVersion?: string | null;
  name: string;
  role?: Role;
  token?: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const base = apiBase();
  const src =
    base && userId && avatarVersion && token
      ? `${base}/profile-pictures/${encodeURIComponent(userId)}?v=${encodeURIComponent(avatarVersion)}&token=${encodeURIComponent(token)}`
      : null;
  const show = src && failed !== src ? src : null;
  return (
    <div className={"avatar" + (role ? " role-" + role.toLowerCase() : "") + (className ? " " + className : "")}>
      {show ? (
        <img
          src={show}
          alt={`${name}'s profile picture`}
          onError={() => setFailed(show)}
          style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }}
        />
      ) : (
        initials(name)
      )}
    </div>
  );
}
