CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  hashed_password TEXT NOT NULL,
  username TEXT,
  verified BOOLEAN DEFAULT 0,
  verification_token TEXT,
  modified_by TEXT,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  membership_status TEXT DEFAULT 'unverified',
  first_name TEXT,
  last_name TEXT,
  role TEXT DEFAULT 'member',
  account_status TEXT DEFAULT 'active',
  last_login TIMESTAMP,
  avatar TEXT DEFAULT NULL,
  token_expiry DATETIME,
  reset_token TEXT,
  firebase_uid TEXT,
  deleted_at TIMESTAMP
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_name TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  postal_code TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  modified_by INTEGER,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  street_address TEXT NOT NULL,
  street_address_second TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  country TEXT NOT NULL,
  location_open BOOLEAN,
  phone TEXT,
  website_url TEXT,
  FOREIGN KEY (modified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE shops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  created_by INTEGER NOT NULL,
  modified_by INTEGER,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  id_location INTEGER NOT NULL,
  content_status TEXT NOT NULL DEFAULT 'active' CHECK (content_status IN ('active', 'hidden', 'duplicate')),
  duplicate_of_shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
  brand_key TEXT,
  hidden_source TEXT,
  hidden_reason TEXT,
  hidden_at TIMESTAMP,
  hidden_by_user_id INTEGER,
  FOREIGN KEY (id_location) REFERENCES locations(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (modified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE shop_categories (
  shop_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (shop_id, category_id)
);

CREATE TABLE shop_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL,
  location_id INTEGER NOT NULL,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'open',
  FOREIGN KEY (shop_id) REFERENCES shops(id),
  FOREIGN KEY (location_id) REFERENCES locations(id)
);

CREATE TABLE votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  upvote BOOLEAN NOT NULL DEFAULT 0,
  downvote BOOLEAN NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_id, user_id),
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  date_created DATETIME DEFAULT CURRENT_TIMESTAMP,
  date_modified DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE saved_shops (
  user_id INTEGER NOT NULL,
  shop_id INTEGER NOT NULL,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, shop_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

CREATE TABLE comment_reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comment_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like', 'love', 'care', 'haha', 'wow', 'angry', 'sad')),
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (comment_id, user_id),
  FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  visibility TEXT NOT NULL DEFAULT 'private',
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE collection_shops (
  collection_id INTEGER NOT NULL,
  shop_id INTEGER NOT NULL,
  sort_order INTEGER DEFAULT 0,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (collection_id, shop_id),
  FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

CREATE TABLE shop_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL,
  reporter_user_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'wrong_location', 'closed', 'duplicate')),
  details TEXT,
  moderator_outcome TEXT NOT NULL DEFAULT 'needs_more_information' CHECK (moderator_outcome IN ('action_taken', 'no_action_needed', 'needs_more_information')),
  moderation_actions TEXT NOT NULL,
  report_status TEXT NOT NULL DEFAULT 'open' CHECK (report_status IN ('open', 'reviewed', 'resolved', 'dismissed')),
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modified TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
  duplicate_shop_id INTEGER REFERENCES shops(id) ON DELETE SET NULL,
  suggested_latitude REAL,
  suggested_longitude REAL,
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMP,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE report_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL,
  moderator_user_id INTEGER,
  action_type TEXT NOT NULL,
  action_payload TEXT,
  notes TEXT,
  date_created TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (report_id) REFERENCES shop_reports(id) ON DELETE CASCADE,
  FOREIGN KEY (moderator_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE brands (
  brand_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'allowed', 'blocked', 'needs_review')),
  known_location_count INTEGER,
  last_chain_score REAL,
  last_signals_json TEXT,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by_user_id INTEGER
);

CREATE TABLE brand_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('block', 'unblock', 'set_review', 'set_allowed')),
  reason TEXT,
  payload_json TEXT,
  actor_user_id INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (brand_key) REFERENCES brands(brand_key) ON DELETE CASCADE
);

CREATE TABLE shop_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  submitted_by_user_id INTEGER NOT NULL,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  brand_key TEXT,
  chain_score REAL NOT NULL DEFAULT 0,
  signals_json TEXT,
  payload_json TEXT NOT NULL,
  reviewed_by_user_id INTEGER,
  reviewed_at TIMESTAMP,
  review_note TEXT,
  approved_shop_id INTEGER,
  FOREIGN KEY (brand_key) REFERENCES brands(brand_key),
  FOREIGN KEY (approved_shop_id) REFERENCES shops(id)
);

CREATE INDEX idx_brand_actions_brand_key_created ON brand_actions (brand_key, created_at DESC);
CREATE INDEX idx_brands_status ON brands (status);
CREATE INDEX idx_collection_shops_collection ON collection_shops (collection_id, sort_order, date_created DESC);
CREATE INDEX idx_collections_user ON collections (user_id, date_created DESC);
CREATE INDEX idx_comment_reactions_comment_type ON comment_reactions (comment_id, reaction_type);
CREATE INDEX idx_comment_reactions_user ON comment_reactions (user_id, date_created DESC);
CREATE INDEX idx_comments_shop ON comments (shop_id, date_created DESC);
CREATE INDEX idx_comments_user ON comments (user_id, date_created DESC);
CREATE INDEX idx_report_actions_moderator ON report_actions (moderator_user_id, date_created DESC);
CREATE INDEX idx_report_actions_report ON report_actions (report_id, date_created DESC);
CREATE INDEX idx_saved_shops_shop ON saved_shops (shop_id);
CREATE INDEX idx_saved_shops_user ON saved_shops (user_id, date_created DESC);
CREATE INDEX idx_shop_locations_status ON shop_locations (status);
CREATE INDEX idx_shop_reports_duplicate_target ON shop_reports (duplicate_shop_id);
CREATE INDEX idx_shop_reports_queue ON shop_reports (report_status, reason, date_created DESC);
CREATE INDEX idx_shop_reports_reporter ON shop_reports (reporter_user_id, date_created DESC);
CREATE INDEX idx_shop_reports_resolved_by ON shop_reports (resolved_by, resolved_at DESC);
CREATE INDEX idx_shop_reports_shop ON shop_reports (shop_id, date_created DESC);
CREATE INDEX idx_shop_reports_status ON shop_reports (report_status, moderator_outcome);
CREATE INDEX idx_shop_submissions_queue ON shop_submissions (status, submitted_at DESC);
CREATE INDEX idx_shop_submissions_user ON shop_submissions (submitted_by_user_id, submitted_at DESC);
CREATE INDEX idx_shops_brand_key ON shops (brand_key);
CREATE INDEX idx_shops_content_status ON shops (content_status);
CREATE INDEX idx_shops_content_status_brand ON shops (content_status, brand_key);
CREATE INDEX idx_shops_duplicate_of ON shops (duplicate_of_shop_id);
CREATE INDEX idx_shops_hidden_source ON shops (hidden_source);
CREATE UNIQUE INDEX ux_shop_reports_open_by_target ON shop_reports (reporter_user_id, shop_id, IFNULL(location_id, -1), reason) WHERE report_status IN ('open', 'reviewed');
