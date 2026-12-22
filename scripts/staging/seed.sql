INSERT INTO users (email, hashed_password, username, verified, membership_status, first_name, last_name, role, account_status)
VALUES ('staging-owner@example.test', 'synthetic-placeholder-not-valid', 'staging-owner', 1, 'member', 'Stage', 'Owner', 'member', 'active');

INSERT INTO categories (category_name, description)
VALUES ('Staging Test Category', 'Synthetic category for staging validation');

INSERT INTO locations (postal_code, latitude, longitude, street_address, city, state, country, location_open)
VALUES ('00000', 40.0000, -75.0000, '123 Test Plaza', 'Sampletown', 'PA', 'US', 1);

INSERT INTO shops (name, description, created_by, id_location)
VALUES ('Staging Demo Sandwich Shop', 'Synthetic record for isolated staging validation', 1, 1);

INSERT INTO shop_categories (shop_id, category_id)
VALUES (1, 1);

INSERT INTO shop_locations (shop_id, location_id)
VALUES (1, 1);
