const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: string;
}

export interface Property {
  id: number;
  name: string;
  address: string;
  owner_id: number;
  status: string;
}

export interface Room {
  id: number;
  property_id: number;
  name: string;
  floor: string | null;
  notes: string | null;
}

export interface InventoryItem {
  id: number;
  property_id: number;
  room_id: number;
  name: string;
  category: string | null;
  condition: string;
  confidence_score: number;
  requires_human_review: boolean;
  estimated_value: number | null;
  disposition: string;
  image_url?: string;
  notes?: string | null;
  /** Number of identical units stacked into this one entry (e.g. 6 matching chairs). */
  quantity?: number;
}

export interface ClearanceReport {
  property_id: number;
  total_items: number;
  items_by_disposition: Record<string, number>;
  gross_sales_proceeds: number;
  service_fees: number;
  removal_expenses: number;
  net_proceeds: number;
  clearance_complete: boolean;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = body.detail || `Request failed (${res.status})`;
    throw new Error(res.status === 401 ? `401: ${detail}` : detail);
  }
  return res.json() as Promise<T>;
}

export function login(email: string, password: string) {
  return apiFetch<{ access_token: string; token_type: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function register(email: string, full_name: string, password: string) {
  return apiFetch<User>("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, full_name, password, role: "owner" }),
  });
}

export function listProperties(token: string) {
  return apiFetch<Property[]>("/properties", {}, token);
}

export function createProperty(token: string, name: string, address: string) {
  return apiFetch<Property>(
    "/properties",
    { method: "POST", body: JSON.stringify({ name, address }) },
    token
  );
}

export function listRooms(token: string, propertyId: number) {
  return apiFetch<Room[]>(`/properties/${propertyId}/rooms`, {}, token);
}

export function createRoom(token: string, propertyId: number, name: string, floor?: string) {
  return apiFetch<Room>(
    `/properties/${propertyId}/rooms`,
    { method: "POST", body: JSON.stringify({ name, floor: floor || null }) },
    token
  );
}

export function listItems(token: string, propertyId: number) {
  return apiFetch<InventoryItem[]>(`/properties/${propertyId}/items`, {}, token);
}

export function createInventoryItem(
  token: string,
  propertyId: number,
  roomId: number,
  payload: {
    name: string;
    category?: string | null;
    condition?: string;
    confidence_score?: number;
    estimated_value?: number | null;
    image_url?: string | null;
    quantity?: number;
  }
) {
  return apiFetch<InventoryItem>(
    `/properties/${propertyId}/rooms/${roomId}/items`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function updateInventoryItem(
  token: string,
  propertyId: number,
  itemId: number,
  payload: {
    name?: string;
    estimated_value?: number | null;
    image_url?: string | null;
    notes?: string | null;
  }
) {
  return apiFetch<InventoryItem>(
    `/properties/${propertyId}/items/${itemId}`,
    { method: "PATCH", body: JSON.stringify(payload) },
    token
  );
}

export function deleteInventoryItem(
  token: string,
  propertyId: number,
  itemId: number
) {
  return apiFetch<void>(
    `/properties/${propertyId}/items/${itemId}`,
    { method: "DELETE" },
    token
  );
}

export function approveItem(token: string, propertyId: number, itemId: number, disposition: string) {
  return apiFetch(
    `/properties/${propertyId}/items/${itemId}/approve`,
    { method: "POST", body: JSON.stringify({ disposition }) },
    token
  );
}

export function getClearanceReport(token: string, propertyId: number) {
  return apiFetch<ClearanceReport>(`/properties/${propertyId}/report`, {}, token);
}

export interface PilotMetrics {
  property_id: number;
  total_rooms: number;
  total_items: number;
  human_review_items: number;
  automation_percentage: number;
  listings_generated: number;
  items_sold: number;
  sales_conversion_rate: number;
  gross_sales_proceeds: number;
  removal_expenses: number;
  net_proceeds: number;
}

export interface PartnerSummary {
  partner_id: number;
  name: string;
  partner_type: string;
  active: boolean;
}

export interface PartnerReferral {
  partner_id: number;
  property_id: number;
  property_name: string;
  status: string;
}

export function getPilotMetrics(token: string, propertyId: number) {
  return apiFetch<PilotMetrics>(`/properties/${propertyId}/pilot-metrics`, {}, token);
}

export function getPartnerSummary(token: string, partnerId: number) {
  return apiFetch<PartnerSummary>(`/partners/${partnerId}/summary`, {}, token);
}

export function createPartnerReferral(
  token: string,
  partnerId: number,
  propertyName: string,
  propertyAddress: string
) {
  return apiFetch<PartnerReferral>(
    `/partners/${partnerId}/referrals`,
    {
      method: "POST",
      body: JSON.stringify({
        property_name: propertyName,
        property_address: propertyAddress,
      }),
    },
    token
  );
}

export interface RoomVideo {
  id: number;
  property_id: number;
  room_id: number;
  s3_key: string;
  filename: string;
  content_type: string;
  status: string;
  duration_seconds: number | null;
  frame_count: number | null;
}

export interface VideoUploadResponse {
  video: RoomVideo;
  upload_url: string;
}

export function listRoomVideos(token: string, propertyId: number, roomId: number) {
  return apiFetch<RoomVideo[]>(
    `/properties/${propertyId}/rooms/${roomId}/videos`,
    {},
    token
  );
}

export function createVideoUpload(
  token: string,
  propertyId: number,
  roomId: number,
  filename: string,
  contentType = "video/mp4",
  durationSeconds?: number
) {
  return apiFetch<VideoUploadResponse>(
    `/properties/${propertyId}/rooms/${roomId}/videos`,
    {
      method: "POST",
      body: JSON.stringify({
        filename,
        content_type: contentType,
        duration_seconds: durationSeconds ?? null,
      }),
    },
    token
  );
}

export function completeVideoUpload(
  token: string,
  propertyId: number,
  roomId: number,
  videoId: number
) {
  return apiFetch<RoomVideo>(
    `/properties/${propertyId}/rooms/${roomId}/videos/${videoId}/complete`,
    { method: "POST" },
    token
  );
}

export interface MarketplaceListing {
  id: number;
  property_id: number;
  item_id: number;
  platform: string;
  title: string;
  description: string;
  price: number;
  status: string;
  external_id: string | null;
  external_url: string | null;
}

export function listListings(token: string, propertyId: number) {
  return apiFetch<MarketplaceListing[]>(
    `/properties/${propertyId}/listings`,
    {},
    token
  );
}

export function createListing(
  token: string,
  propertyId: number,
  itemId: number,
  payload: { platform: string; title: string; description: string; price: number }
) {
  return apiFetch<MarketplaceListing>(
    `/properties/${propertyId}/items/${itemId}/listings`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function publishListing(
  token: string,
  propertyId: number,
  listingId: number
) {
  return apiFetch<MarketplaceListing>(
    `/properties/${propertyId}/listings/${listingId}/publish`,
    { method: "POST" },
    token
  );
}

export interface BuyerInquiry {
  id: number;
  property_id: number;
  listing_id: number;
  buyer_name: string;
  buyer_contact: string;
  message: string;
  status: string;
}

export interface PickupSchedule {
  id: number;
  property_id: number;
  listing_id: number;
  buyer_name: string;
  scheduled_at: string;
  status: string;
}

export interface ServiceProvider {
  id: number;
  name: string;
  service_type: string;
  contact_email: string;
}

export interface ProviderBooking {
  id: number;
  property_id: number;
  provider_id: number;
  service_type: string;
  scheduled_date: string;
  status: string;
}

export function listInquiries(token: string, propertyId: number) {
  return apiFetch<BuyerInquiry[]>(`/properties/${propertyId}/inquiries`, {}, token);
}

export function listPickups(token: string, propertyId: number) {
  return apiFetch<PickupSchedule[]>(`/properties/${propertyId}/pickups`, {}, token);
}

export function listProviders(token: string) {
  return apiFetch<ServiceProvider[]>("/providers", {}, token);
}

export function listBookings(token: string, propertyId: number) {
  return apiFetch<ProviderBooking[]>(`/properties/${propertyId}/bookings`, {}, token);
}

export function createBooking(
  token: string,
  propertyId: number,
  payload: { provider_id: number; service_type: string; scheduled_date: string }
) {
  return apiFetch<ProviderBooking>(
    `/properties/${propertyId}/bookings`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export interface AdminOverview {
  total_users: number;
  total_properties: number;
  total_items: number;
  items_needing_review: number;
  total_listings: number;
  total_partners: number;
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  details: string | null;
  created_at: string;
}

export function getAdminOverview(token: string) {
  return apiFetch<AdminOverview>("/admin/overview", {}, token);
}

export function listAuditLogs(token: string) {
  return apiFetch<AuditLogEntry[]>("/admin/audit-logs", {}, token);
}

export interface ItemPhotoUploadResponse {
  upload_url: string;
  s3_key: string;
  image_url: string;
}

export function createItemPhotoUpload(
  propertyId: number,
  itemId: number,
  filename = "studio.png",
  contentType = "image/png",
  token?: string
) {
  return apiFetch<ItemPhotoUploadResponse>(
    `/properties/${propertyId}/items/${itemId}/photo-upload`,
    {
      method: "POST",
      body: JSON.stringify({ filename, content_type: contentType }),
    },
    token
  );
}

export interface PortalSyncState {
  selectedDates?: string[];
  dateTimes?: Record<string, string>;
  dateHourRanges?: Record<string, { start: number; end: number }>;
  polishedListings?: Record<number, { title: string; description: string }>;
  connectedMarketplaces?: string[];
  autoDonateDays?: 0 | 7 | 14;
  phone?: string;
}

export interface PortalStateResponse {
  state: PortalSyncState;
  updated_at: number;
}

export function getPortalState(token: string, propertyId: number) {
  return apiFetch<PortalStateResponse>(
    `/properties/${propertyId}/portal-state`,
    {},
    token
  );
}

export function savePortalState(
  token: string,
  propertyId: number,
  state: PortalSyncState,
  updatedAt: number
) {
  return apiFetch<PortalStateResponse>(
    `/properties/${propertyId}/portal-state`,
    {
      method: "PUT",
      body: JSON.stringify({ state, updated_at: updatedAt }),
    },
    token
  );
}
