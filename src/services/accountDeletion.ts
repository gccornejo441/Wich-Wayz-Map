import { auth } from "./firebase";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  deleteUser as firebaseDeleteUser,
} from "firebase/auth";
import { authApiRequest } from "./apiClient";

export class RequiresRecentLoginError extends Error {
  constructor(message = "Recent authentication required") {
    super(message);
    this.name = "RequiresRecentLoginError";
  }
}

export const reauthWithPassword = async (password: string): Promise<void> => {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error("No authenticated user found");
  }

  const credential = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, credential);
};

export const deleteAccountCallable = async (userId: number): Promise<void> => {
  void userId;
  try {
    await authApiRequest<{ ok: boolean }>("/delete-account", {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.toLowerCase().includes("recent")
    ) {
      throw new RequiresRecentLoginError(error.message);
    }
    throw error;
  }
};

export const deleteAccountAndSignOut = async (
  userId: number,
): Promise<void> => {
  await deleteAccountCallable(userId);

  const user = auth.currentUser;
  if (user) {
    await firebaseDeleteUser(user);
  }
};
