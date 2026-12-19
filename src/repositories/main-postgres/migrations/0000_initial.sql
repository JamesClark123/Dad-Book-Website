CREATE TYPE "public"."photo_status" AS ENUM('processing', 'ready', 'failed_upload', 'remove_failed');--> statement-breakpoint
CREATE TYPE "public"."photo_variant" AS ENUM('original', 'w320', 'w640', 'w960', 'w1440', 'w2048', 'jpeg1440', 'share', 'icon');--> statement-breakpoint
CREATE TABLE "admin_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"password_self_set" boolean DEFAULT false NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"temp_password_set_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_account_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "author_profile" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text,
	"short_bio" jsonb,
	"full_bio" jsonb,
	"headshot_photo_id" uuid,
	"about_photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "author_profile_singleton" CHECK ("author_profile"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "book" (
	"id" integer PRIMARY KEY NOT NULL,
	"title" text,
	"subtitle" text,
	"blurb" text,
	"cover_photo_id" uuid,
	"retailer_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "book_singleton" CHECK ("book"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "email_throttle" (
	"email" text PRIMARY KEY NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"not_before" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "photo_status" NOT NULL,
	"alt_text" text,
	"original_content_type" text NOT NULL,
	"original_size_bytes" integer NOT NULL,
	"width" integer,
	"height" integer,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photo_size_cap" CHECK ("photo"."original_size_bytes" <= 20971520)
);
--> statement-breakpoint
CREATE TABLE "photo_blob" (
	"photo_id" uuid NOT NULL,
	"variant" "photo_variant" NOT NULL,
	"bytes" "bytea" NOT NULL,
	CONSTRAINT "photo_blob_photo_id_variant_pk" PRIMARY KEY("photo_id","variant")
);
--> statement-breakpoint
CREATE TABLE "photo_version" (
	"photo_id" uuid NOT NULL,
	"variant" "photo_variant" NOT NULL,
	"content_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"content_hash" text NOT NULL,
	"is_public" boolean NOT NULL,
	CONSTRAINT "photo_version_photo_id_variant_pk" PRIMARY KEY("photo_id","variant"),
	CONSTRAINT "photo_version_original_private" CHECK ("photo_version"."variant" <> 'original' OR "photo_version"."is_public" = false)
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"admin_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "session_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"logo_photo_id" uuid,
	"copyright_line" text,
	"contact_email" text,
	"social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"newsletter_url" text,
	"home_title" text,
	"about_title" text,
	"home_share_description" text,
	"about_share_description" text,
	"home_share_photo_id" uuid,
	"about_share_photo_id" uuid,
	"site_icon_photo_id" uuid,
	"launched" boolean DEFAULT false NOT NULL,
	"launched_once" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_singleton" CHECK ("site_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "source_throttle" (
	"bucket" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"blocked_until" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "author_profile" ADD CONSTRAINT "author_profile_headshot_photo_id_photo_id_fk" FOREIGN KEY ("headshot_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book" ADD CONSTRAINT "book_cover_photo_id_photo_id_fk" FOREIGN KEY ("cover_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_blob" ADD CONSTRAINT "photo_blob_version_fk" FOREIGN KEY ("photo_id","variant") REFERENCES "public"."photo_version"("photo_id","variant") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_version" ADD CONSTRAINT "photo_version_photo_id_photo_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_admin_account_id_admin_account_id_fk" FOREIGN KEY ("admin_account_id") REFERENCES "public"."admin_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_logo_photo_id_photo_id_fk" FOREIGN KEY ("logo_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_home_share_photo_id_photo_id_fk" FOREIGN KEY ("home_share_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_about_share_photo_id_photo_id_fk" FOREIGN KEY ("about_share_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_site_icon_photo_id_photo_id_fk" FOREIGN KEY ("site_icon_photo_id") REFERENCES "public"."photo"("id") ON DELETE restrict ON UPDATE no action;