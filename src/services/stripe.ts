import { authApiRequest } from "./apiClient";

interface PaymentLinkResponse {
  url?: string;
  error?: string;
  message?: string;
}

export const createPaymentLink = async () => {
  try {
    const data = await authApiRequest<PaymentLinkResponse>(
      "/create-payment-link",
      { method: "POST" },
    );

    if (!data.url) {
      throw new Error("Payment link response did not include a URL.");
    }

    return data.url;
  } catch (error) {
    console.error("Error creating payment link:", error);
    throw error;
  }
};
