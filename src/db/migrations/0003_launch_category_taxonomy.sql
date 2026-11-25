-- Custom SQL migration file, put your code below! ---- Launch category taxonomy (controlled; later migrations extend it). Slugs are the stable keys.
INSERT INTO "categories" ("slug", "name", "position") VALUES
	('technology', 'Technology', 1),
	('home-and-garden', 'Home & garden', 2),
	('fashion', 'Fashion', 3)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "categories" ("slug", "name", "parent_id", "position")
SELECT child.slug, child.name, parent.id, child.position
FROM (VALUES
	('phones', 'Phones', 'technology', 1),
	('computers', 'Computers', 'technology', 2),
	('tvs', 'TVs', 'technology', 3),
	('home-appliances', 'Home appliances', 'home-and-garden', 1),
	('tools', 'Tools', 'home-and-garden', 2),
	('clothing', 'Clothing', 'fashion', 1),
	('shoes', 'Shoes', 'fashion', 2),
	('accessories', 'Accessories', 'fashion', 3)
) AS child(slug, name, parent_slug, position)
JOIN "categories" AS parent ON parent.slug = child.parent_slug
ON CONFLICT ("slug") DO NOTHING;
