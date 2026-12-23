import { executeQuery } from "../lib/db.js";
import { withDbUser } from "../lib/withAuth.js";
import { sanitizeUsername, validateUsername } from "../lib/username.js";

const PROFILE_FIELDS = new Set([
  "first_name",
  "last_name",
  "username",
  "avatar",
  "bio",
  "favorite_sandwich",
  "favorite_shop_id",
  "profile_visibility",
]);

const SAFE_USER_COLUMNS = [
  "id",
  "firebase_uid",
  "email",
  "username",
  "username_finalized_at",
  "verified",
  "first_name",
  "last_name",
  "role",
  "membership_status",
  "account_status",
  "avatar",
  "bio",
  "favorite_sandwich",
  "favorite_shop_id",
  "profile_visibility",
  "auth_provider",
  "date_created",
  "last_login",
];

const getUserColumns = async () => {
  const columns = await executeQuery("PRAGMA table_info(users)");
  return new Set(columns.map((column) => String(column.name)));
};

const getSafeUser = async (userId) => {
  const columns = await getUserColumns();
  const projection = SAFE_USER_COLUMNS.filter((column) =>
    columns.has(column),
  ).join(", ");
  const rows = await executeQuery(
    `SELECT ${projection} FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  return rows[0] ? toSafeUser(rows[0]) : null;
};

const toSafeUser = (user) => ({
  id: user.id,
  firebaseUid: user.firebase_uid,
  email: user.email,
  username: user.username,
  usernameFinalizedAt: user.username_finalized_at ?? null,
  verified: Boolean(user.verified),
  firstName: user.first_name ?? null,
  lastName: user.last_name ?? null,
  role: user.role,
  membershipStatus: user.membership_status,
  accountStatus: user.account_status,
  avatar: user.avatar ?? null,
  bio: user.bio ?? null,
  favoriteSandwich: user.favorite_sandwich ?? null,
  favoriteShopId:
    user.favorite_shop_id == null ? null : Number(user.favorite_shop_id),
  profileVisibility: user.profile_visibility || "public",
  authProvider: user.auth_provider || "password",
  dateCreated: user.date_created,
  lastLogin: user.last_login ?? null,
});

const isAdmin = (req) => req.dbUser.role === "admin";

async function handler(req, res) {
  const userId = Number(req.query.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: "Invalid user id" });
  }

  if (Number(req.dbUser.id) !== userId && !isAdmin(req)) {
    return res.status(403).json({ message: "Access denied" });
  }

  if (req.method === "GET") {
    try {
      const user = await getSafeUser(userId);
      if (!user) return res.status(404).json({ message: "User not found" });
      return res.status(200).json(user);
    } catch (error) {
      console.error("Failed to fetch user profile:", error);
      return res.status(500).json({ message: "Failed to fetch user" });
    }
  }

  if (req.method === "PATCH" || req.method === "PUT") {
    const updatesBody =
      req.body && typeof req.body === "object" ? req.body : {};
    const keys = Object.keys(updatesBody);
    const forbidden = keys.filter(
      (key) =>
        !PROFILE_FIELDS.has(key) &&
        !(key === "role" && isAdmin(req)) &&
        !(key === "accountStatus" && isAdmin(req)),
    );
    if (forbidden.length) {
      return res
        .status(403)
        .json({ message: "One or more fields cannot be modified" });
    }

    const updates = [];
    const args = [];
    let requestedUsername = null;
    let availableColumns;
    try {
      availableColumns = await getUserColumns();
    } catch (error) {
      console.error("Failed to inspect user profile fields:", error);
      return res.status(500).json({ message: "Failed to update user" });
    }

    for (const field of PROFILE_FIELDS) {
      if (updatesBody[field] === undefined) continue;
      if (!availableColumns.has(field)) {
        return res.status(409).json({
          message: "One or more profile fields are unavailable",
        });
      }
      const value = updatesBody[field];
      if (field === "username") {
        if (typeof value !== "string")
          return res.status(400).json({ message: "Username must be a string" });
        requestedUsername = value.trim();
        const validation = validateUsername(requestedUsername);
        if (!validation.ok)
          return res
            .status(400)
            .json({ message: validation.reason || "Invalid username" });
        continue;
      }
      if (field === "favorite_shop_id") {
        const parsed = value === null || value === "" ? null : Number(value);
        if (parsed !== null && (!Number.isInteger(parsed) || parsed <= 0)) {
          return res.status(400).json({ message: "Invalid favorite shop" });
        }
        updates.push(`${field} = ?`);
        args.push(parsed);
        continue;
      }
      if (
        field === "profile_visibility" &&
        value !== "public" &&
        value !== "private"
      ) {
        return res.status(400).json({ message: "Invalid profile visibility" });
      }
      updates.push(`${field} = ?`);
      args.push(
        field === "bio" && typeof value === "string"
          ? value.trim().slice(0, 280)
          : value,
      );
    }

    if (updatesBody.role !== undefined) {
      if (!isAdmin(req))
        return res.status(403).json({ message: "Insufficient permissions" });
      if (!["admin", "editor", "member", "viewer"].includes(updatesBody.role)) {
        return res.status(400).json({ message: "Invalid role" });
      }
      updates.push("role = ?");
      args.push(updatesBody.role);
    }
    if (updatesBody.accountStatus !== undefined) {
      if (!isAdmin(req))
        return res.status(403).json({ message: "Insufficient permissions" });
      if (!["active", "suspended"].includes(updatesBody.accountStatus)) {
        return res.status(400).json({ message: "Invalid account status" });
      }
      updates.push("account_status = ?");
      args.push(updatesBody.accountStatus);
    }

    try {
      if (requestedUsername !== null) {
        if (!availableColumns.has("username_finalized_at")) {
          return res.status(409).json({
            message:
              "Username updates are unavailable until migrations are applied",
          });
        }
        const existing = await executeQuery(
          "SELECT username, username_finalized_at FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
          [userId],
        );
        if (!existing.length)
          return res.status(404).json({ message: "User not found" });
        if (existing[0].username_finalized_at)
          return res
            .status(400)
            .json({ message: "Username is already finalized" });
        const normalized = sanitizeUsername(requestedUsername);
        if (
          String(existing[0].username ?? "").toLowerCase() !==
          normalized.toLowerCase()
        ) {
          updates.push(
            "username = ?",
            "username_finalized_at = CURRENT_TIMESTAMP",
          );
          args.push(normalized);
        }
      }
      if (!updates.length)
        return res.status(400).json({ message: "No updates provided" });
      await executeQuery(
        `UPDATE users SET ${updates.join(", ")}, date_modified = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL`,
        [...args, userId],
      );
      const user = await getSafeUser(userId);
      return res.status(200).json(user);
    } catch (error) {
      console.error("Failed to update user profile:", error);
      return res.status(500).json({ message: "Failed to update user" });
    }
  }

  if (req.method === "DELETE") {
    try {
      const existing = await executeQuery(
        "SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
        [userId],
      );
      if (!existing.length)
        return res.status(404).json({ message: "User not found" });
      await executeQuery(
        `UPDATE users SET email = ?, first_name = NULL, last_name = NULL, avatar = NULL,
          verification_token = NULL, token_expiry = NULL, reset_token = NULL,
          verified = 0, hashed_password = ?, account_status = 'deleted',
          deleted_at = CURRENT_TIMESTAMP,
          date_modified = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL`,
        [
          `deleted-user-${userId}-${Date.now()}@deleted.local`,
          `deleted-account-${userId}-${Date.now()}`,
          userId,
        ],
      );
      return res.status(204).end();
    } catch (error) {
      console.error("Failed to delete user account:", error);
      return res.status(500).json({ message: "Failed to delete user" });
    }
  }

  return res.status(405).json({ message: "Method Not Allowed" });
}

export default withDbUser(handler);
