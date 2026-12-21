import { PropsWithChildren } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShopsProvider, useShops } from "@/context/shopContext";
import { ShopWithUser } from "@models/ShopWithUser";
import { Location } from "@models/Location";

const mocks = vi.hoisted(() => ({
  cacheData: vi.fn(),
  getCachedData: vi.fn(),
  getLocationCount: vi.fn(),
  getShops: vi.fn(),
  invalidateSearchIndex: vi.fn(),
}));

vi.mock("@/services/indexedDB", () => ({
  cacheData: mocks.cacheData,
  getCachedData: mocks.getCachedData,
  SHOPS_STORE: "shops",
  LOCATIONS_STORE: "locations",
}));

vi.mock("@/services/apiClient", () => ({
  getLocationCount: mocks.getLocationCount,
}));

vi.mock("@/services/shopService", () => ({
  GetShops: mocks.getShops,
}));

vi.mock("@/services/searchIndex", () => ({
  invalidateSearchIndex: mocks.invalidateSearchIndex,
}));

const cachedShop = {
  id: 1,
  name: "Cached shop",
  created_by: 1,
} as ShopWithUser;

const filteredShop = {
  id: 2,
  name: "Filtered shop",
  created_by: 1,
} as ShopWithUser;

const cachedLocation: Location = {
  id: 10,
  postal_code: "10001",
  latitude: 40.75,
  longitude: -73.99,
  street_address: "1 Main Street",
  city: "New York",
  state: "NY",
  country: "US",
};

const wrapper = ({ children }: PropsWithChildren) => (
  <ShopsProvider>{children}</ShopsProvider>
);

describe("ShopsProvider initialization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { type: "navigate" } as PerformanceNavigationTiming,
    ]);
    mocks.getCachedData.mockImplementation(async (store: string) =>
      store === "shops" ? [cachedShop] : [cachedLocation],
    );
    mocks.getLocationCount.mockResolvedValue(1);
  });

  it("restores cached filtered shops while initializing cached shops", async () => {
    sessionStorage.setItem("filtered_shops", JSON.stringify([filteredShop]));

    const { result } = renderHook(() => useShops(), { wrapper });

    await waitFor(() => {
      expect(result.current.shops).toEqual([cachedShop]);
      expect(result.current.filtered).toEqual([filteredShop]);
    });

    expect(result.current.displayedShops).toEqual([filteredShop]);
    expect(mocks.getShops).not.toHaveBeenCalled();
  });

  it("initializes cached shops when no filtered shop data is stored", async () => {
    const { result } = renderHook(() => useShops(), { wrapper });

    await waitFor(() => {
      expect(result.current.shops).toEqual([cachedShop]);
    });

    expect(result.current.filtered).toEqual([]);
    expect(result.current.displayedShops).toEqual([cachedShop]);
    expect(mocks.getShops).not.toHaveBeenCalled();
  });
});
