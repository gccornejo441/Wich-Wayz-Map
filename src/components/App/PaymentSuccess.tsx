import { useAuth } from "../../context/authContext";
import { useEffect, useState } from "react";
import { getMyUserMetadata } from "../../services/apiClient";
import Confetti from "react-confetti";
import { ROUTES } from "../../constants/routes";

const PaymentSuccess = () => {
  const { setUserMetadata } = useAuth();
  const [membershipStatus, setMembershipStatus] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [windowDimensions, setWindowDimensions] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  useEffect(() => {
    const updateSessionMetadata = async () => {
      try {
        const userMetadata = await getMyUserMetadata();
        setUserMetadata(userMetadata);
        sessionStorage.setItem(
          "safeUserMetadata",
          JSON.stringify(userMetadata),
        );
        setMembershipStatus(userMetadata.membershipStatus);
        setUserName(userMetadata.username);
      } catch (error) {
        console.error("Error retrieving user metadata:", error);
      }
    };

    updateSessionMetadata();
  }, [setUserMetadata]);

  useEffect(() => {
    const handleResize = () => {
      setWindowDimensions({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-gray-50">
      <Confetti
        width={windowDimensions.width}
        height={windowDimensions.height}
      />
      <h1 className="text-4xl font-bold text-green-600">
        🎉 Payment Successful! 🎉
      </h1>
      <p className="text-lg text-gray-700 mt-4">
        {userName ? `Welcome, ${userName}! ` : ""} Your membership has been
        successfully updated.
      </p>
      {membershipStatus && (
        <p className="text-lg mt-4">
          <strong>Membership Status:</strong> {membershipStatus}
        </p>
      )}
      <button
        onClick={() => (window.location.href = ROUTES.HOME)}
        className="mt-6 px-6 py-3 bg-primary text-white font-semibold rounded-lg shadow hover:bg-secondary"
      >
        Go to Map
      </button>
    </div>
  );
};

export default PaymentSuccess;
