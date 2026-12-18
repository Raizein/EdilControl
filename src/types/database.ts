/**
 * Tipi del database Supabase, GENERATI da `npm run db:types` a partire dalle
 * migrazioni in `supabase/migrations`. Non modificare a mano.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      activities: {
        Row: {
          id: string;
          organization_id: string;
          site_id: string;
          title: string;
          category: string;
          description: string;
          assignee_id: string | null;
          start_date: string;
          due_date: string;
          status: string;
          priority: string;
          progress: number;
          planned_hours: number;
          actual_hours: number;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          site_id: string;
          title: string;
          category: string;
          description?: string;
          assignee_id?: string | null;
          start_date: string;
          due_date: string;
          status?: string;
          priority?: string;
          progress?: number;
          planned_hours?: number;
          actual_hours?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          site_id?: string;
          title?: string;
          category?: string;
          description?: string;
          assignee_id?: string | null;
          start_date?: string;
          due_date?: string;
          status?: string;
          priority?: string;
          progress?: number;
          planned_hours?: number;
          actual_hours?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activities_assignee_id_fkey";
            columns: ["assignee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activities_assignee_id_same_org";
            columns: ["organization_id", "assignee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "activities_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activities_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activities_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      api_auth_failures: {
        Row: {
          window_start: string;
          hits: number;
        };
        Insert: {
          window_start: string;
          hits?: number;
        };
        Update: {
          window_start?: string;
          hits?: number;
        };
        Relationships: [];
      };
      api_call_log: {
        Row: {
          id: number;
          organization_id: string | null;
          key_id: string | null;
          endpoint: string;
          status: number;
          error_code: string | null;
          event_id: string | null;
          duration_ms: number | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          organization_id?: string | null;
          key_id?: string | null;
          endpoint: string;
          status: number;
          error_code?: string | null;
          event_id?: string | null;
          duration_ms?: number | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          organization_id?: string | null;
          key_id?: string | null;
          endpoint?: string;
          status?: number;
          error_code?: string | null;
          event_id?: string | null;
          duration_ms?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "api_call_log_key_id_fkey";
            columns: ["key_id"];
            isOneToOne: false;
            referencedRelation: "api_keys";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_call_log_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      api_commesse: {
        Row: {
          id: string;
          organization_id: string;
          event_id: string;
          site_code: string;
          name: string;
          client: string;
          address: string;
          city: string;
          occurred_at: string | null;
          site_id: string;
          key_id: string | null;
          response: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          event_id: string;
          site_code: string;
          name: string;
          client: string;
          address: string;
          city: string;
          occurred_at?: string | null;
          site_id: string;
          key_id?: string | null;
          response: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          event_id?: string;
          site_code?: string;
          name?: string;
          client?: string;
          address?: string;
          city?: string;
          occurred_at?: string | null;
          site_id?: string;
          key_id?: string | null;
          response?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "api_commesse_key_id_fkey";
            columns: ["key_id"];
            isOneToOne: false;
            referencedRelation: "api_keys";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_commesse_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_commesse_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
        ];
      };
      api_keys: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          prefix: string;
          key_hash: unknown;
          scopes: string[];
          expires_at: string | null;
          revoked_at: string | null;
          created_by: string | null;
          created_at: string;
          last_used_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          prefix: string;
          key_hash: unknown;
          scopes: string[];
          expires_at?: string | null;
          revoked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          last_used_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          prefix?: string;
          key_hash?: unknown;
          scopes?: string[];
          expires_at?: string | null;
          revoked_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          last_used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "api_keys_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_keys_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      api_rate_counters: {
        Row: {
          key_id: string;
          bucket: string;
          window_start: string;
          hits: number;
        };
        Insert: {
          key_id: string;
          bucket: string;
          window_start: string;
          hits?: number;
        };
        Update: {
          key_id?: string;
          bucket?: string;
          window_start?: string;
          hits?: number;
        };
        Relationships: [
          {
            foreignKeyName: "api_rate_counters_key_id_fkey";
            columns: ["key_id"];
            isOneToOne: false;
            referencedRelation: "api_keys";
            referencedColumns: ["id"];
          },
        ];
      };
      api_scarichi: {
        Row: {
          id: string;
          organization_id: string;
          event_id: string;
          product_id: string;
          quantity: number;
          site_code: string;
          operator_code: string;
          warehouse: string;
          occurred_at: string;
          site_id: string;
          employee_id: string;
          affidamento_id: string | null;
          consumo_id: string;
          key_id: string | null;
          created_at: string;
          warehouse_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          event_id: string;
          product_id: string;
          quantity: number;
          site_code: string;
          operator_code: string;
          warehouse: string;
          occurred_at: string;
          site_id: string;
          employee_id: string;
          affidamento_id?: string | null;
          consumo_id: string;
          key_id?: string | null;
          created_at?: string;
          warehouse_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          event_id?: string;
          product_id?: string;
          quantity?: number;
          site_code?: string;
          operator_code?: string;
          warehouse?: string;
          occurred_at?: string;
          site_id?: string;
          employee_id?: string;
          affidamento_id?: string | null;
          consumo_id?: string;
          key_id?: string | null;
          created_at?: string;
          warehouse_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "api_scarichi_affidamento_id_fkey";
            columns: ["affidamento_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_consumo_id_fkey";
            columns: ["consumo_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_key_id_fkey";
            columns: ["key_id"];
            isOneToOne: false;
            referencedRelation: "api_keys";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_scarichi_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      api_settings: {
        Row: {
          organization_id: string;
          writes_enabled: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          organization_id: string;
          writes_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          organization_id?: string;
          writes_enabled?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "api_settings_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: number;
          organization_id: string;
          at: string;
          profile_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          summary: string;
          details: Json | null;
        };
        Insert: {
          id?: number;
          organization_id: string;
          at?: string;
          profile_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          summary?: string;
          details?: Json | null;
        };
        Update: {
          id?: number;
          organization_id?: string;
          at?: string;
          profile_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string | null;
          summary?: string;
          details?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_logs_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_logs_profile_id_same_org";
            columns: ["organization_id", "profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      daily_report_incidents: {
        Row: {
          report_id: string;
          organization_id: string;
          occurred: boolean;
          description: string;
        };
        Insert: {
          report_id: string;
          organization_id: string;
          occurred?: boolean;
          description?: string;
        };
        Update: {
          report_id?: string;
          organization_id?: string;
          occurred?: boolean;
          description?: string;
        };
        Relationships: [
          {
            foreignKeyName: "daily_report_incidents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_incidents_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_incidents_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      daily_report_materials: {
        Row: {
          id: string;
          report_id: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          source: string;
          warehouse_id: string | null;
          movement_id: string | null;
          employee_id: string | null;
        };
        Insert: {
          id?: string;
          report_id: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          source: string;
          warehouse_id?: string | null;
          movement_id?: string | null;
          employee_id?: string | null;
        };
        Update: {
          id?: string;
          report_id?: string;
          organization_id?: string;
          product_id?: string;
          quantity?: number;
          source?: string;
          warehouse_id?: string | null;
          movement_id?: string | null;
          employee_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "daily_report_materials_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_materials_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_materials_movement_id_same_org";
            columns: ["organization_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_materials_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_materials_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_materials_product_id_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_materials_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_materials_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_materials_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_materials_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      daily_report_workers: {
        Row: {
          report_id: string;
          employee_id: string;
          organization_id: string;
          hours: number;
        };
        Insert: {
          report_id: string;
          employee_id: string;
          organization_id: string;
          hours: number;
        };
        Update: {
          report_id?: string;
          employee_id?: string;
          organization_id?: string;
          hours?: number;
        };
        Relationships: [
          {
            foreignKeyName: "daily_report_workers_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_workers_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_workers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_workers_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_workers_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      daily_report_works: {
        Row: {
          id: string;
          report_id: string;
          organization_id: string;
          position: number;
          description: string;
          activity_id: string | null;
          quantity: number | null;
          unit: string;
        };
        Insert: {
          id?: string;
          report_id: string;
          organization_id: string;
          position?: number;
          description?: string;
          activity_id?: string | null;
          quantity?: number | null;
          unit?: string;
        };
        Update: {
          id?: string;
          report_id?: string;
          organization_id?: string;
          position?: number;
          description?: string;
          activity_id?: string | null;
          quantity?: number | null;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: "daily_report_works_activity_id_fkey";
            columns: ["activity_id"];
            isOneToOne: false;
            referencedRelation: "activities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_works_activity_id_same_org";
            columns: ["organization_id", "activity_id"];
            isOneToOne: false;
            referencedRelation: "activities";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_report_works_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_works_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_report_works_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      daily_reports: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          site_id: string;
          date: string;
          author_id: string | null;
          weather: string;
          temperature: number | null;
          problems: string;
          delays: string;
          notes: string;
          status: string;
          rejection_reason: string;
          submitted_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          site_id: string;
          date: string;
          author_id?: string | null;
          weather: string;
          temperature?: number | null;
          problems?: string;
          delays?: string;
          notes?: string;
          status?: string;
          rejection_reason?: string;
          submitted_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          site_id?: string;
          date?: string;
          author_id?: string | null;
          weather?: string;
          temperature?: number | null;
          problems?: string;
          delays?: string;
          notes?: string;
          status?: string;
          rejection_reason?: string;
          submitted_at?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "daily_reports_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_reports_author_id_same_org";
            columns: ["organization_id", "author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_reports_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_reports_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_reports_reviewed_by_same_org";
            columns: ["organization_id", "reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "daily_reports_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_reports_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      ddt_credit_notes: {
        Row: {
          id: string;
          organization_id: string;
          ddt_id: string;
          status: string;
          number: string;
          date: string | null;
          amount: number | null;
          note: string;
          attachment_path: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          ddt_id: string;
          status?: string;
          number?: string;
          date?: string | null;
          amount?: number | null;
          note?: string;
          attachment_path?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          ddt_id?: string;
          status?: string;
          number?: string;
          date?: string | null;
          amount?: number | null;
          note?: string;
          attachment_path?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ddt_credit_notes_ddt_same_org";
            columns: ["organization_id", "ddt_id"];
            isOneToOne: false;
            referencedRelation: "ddt_documents";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_credit_notes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_credit_notes_updated_by_same_org";
            columns: ["organization_id", "updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      ddt_documents: {
        Row: {
          id: string;
          organization_id: string;
          direction: string;
          kind: string;
          status: string;
          series: string;
          year: number | null;
          number: number | null;
          supplier_number: string;
          supplier_number_norm: string;
          doc_date: string | null;
          causale: string;
          return_reason: string | null;
          return_reason_text: string;
          sender_name: string;
          sender_address: string;
          sender_vat: string;
          sender_place: string;
          recipient_name: string;
          recipient_address: string;
          recipient_vat: string;
          recipient_place: string;
          transport_by: string;
          carrier: string;
          goods_appearance: string;
          packages: number | null;
          weight_kg: number | null;
          port: string;
          transport_start_date: string | null;
          transport_start_time: string | null;
          notes: string;
          site_id: string | null;
          job_ref: string;
          supplier_id: string | null;
          original_ddt_id: string | null;
          purchase_order_id: string | null;
          purchase_order_delivery_id: string | null;
          warehouse_id: string | null;
          operation_id: string | null;
          attachment_path: string | null;
          draft_lines: Json;
          cancel_reason: string;
          cancel_operation_id: string | null;
          issued_at: string | null;
          issued_by: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          direction: string;
          kind: string;
          status: string;
          series?: string;
          year?: number | null;
          number?: number | null;
          supplier_number?: string;
          supplier_number_norm?: string;
          doc_date?: string | null;
          causale?: string;
          return_reason?: string | null;
          return_reason_text?: string;
          sender_name?: string;
          sender_address?: string;
          sender_vat?: string;
          sender_place?: string;
          recipient_name?: string;
          recipient_address?: string;
          recipient_vat?: string;
          recipient_place?: string;
          transport_by?: string;
          carrier?: string;
          goods_appearance?: string;
          packages?: number | null;
          weight_kg?: number | null;
          port?: string;
          transport_start_date?: string | null;
          transport_start_time?: string | null;
          notes?: string;
          site_id?: string | null;
          job_ref?: string;
          supplier_id?: string | null;
          original_ddt_id?: string | null;
          purchase_order_id?: string | null;
          purchase_order_delivery_id?: string | null;
          warehouse_id?: string | null;
          operation_id?: string | null;
          attachment_path?: string | null;
          draft_lines?: Json;
          cancel_reason?: string;
          cancel_operation_id?: string | null;
          issued_at?: string | null;
          issued_by?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          direction?: string;
          kind?: string;
          status?: string;
          series?: string;
          year?: number | null;
          number?: number | null;
          supplier_number?: string;
          supplier_number_norm?: string;
          doc_date?: string | null;
          causale?: string;
          return_reason?: string | null;
          return_reason_text?: string;
          sender_name?: string;
          sender_address?: string;
          sender_vat?: string;
          sender_place?: string;
          recipient_name?: string;
          recipient_address?: string;
          recipient_vat?: string;
          recipient_place?: string;
          transport_by?: string;
          carrier?: string;
          goods_appearance?: string;
          packages?: number | null;
          weight_kg?: number | null;
          port?: string;
          transport_start_date?: string | null;
          transport_start_time?: string | null;
          notes?: string;
          site_id?: string | null;
          job_ref?: string;
          supplier_id?: string | null;
          original_ddt_id?: string | null;
          purchase_order_id?: string | null;
          purchase_order_delivery_id?: string | null;
          warehouse_id?: string | null;
          operation_id?: string | null;
          attachment_path?: string | null;
          draft_lines?: Json;
          cancel_reason?: string;
          cancel_operation_id?: string | null;
          issued_at?: string | null;
          issued_by?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ddt_documents_cancel_operation_fk";
            columns: ["cancel_operation_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_documents_cancelled_by_same_org";
            columns: ["organization_id", "cancelled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_delivery_fk";
            columns: ["purchase_order_delivery_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_documents_issued_by_same_org";
            columns: ["organization_id", "issued_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_operation_fk";
            columns: ["operation_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_documents_order_fk";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_documents_original_same_org";
            columns: ["organization_id", "original_ddt_id"];
            isOneToOne: false;
            referencedRelation: "ddt_documents";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_site_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_supplier_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_documents_warehouse_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      ddt_lines: {
        Row: {
          id: string;
          organization_id: string;
          ddt_id: string;
          position: number;
          product_id: string | null;
          code: string;
          description: string;
          quantity: number;
          unit: string;
          original_line_id: string | null;
          delivery_item_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          ddt_id: string;
          position: number;
          product_id?: string | null;
          code?: string;
          description: string;
          quantity: number;
          unit?: string;
          original_line_id?: string | null;
          delivery_item_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          ddt_id?: string;
          position?: number;
          product_id?: string | null;
          code?: string;
          description?: string;
          quantity?: number;
          unit?: string;
          original_line_id?: string | null;
          delivery_item_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ddt_lines_ddt_same_org";
            columns: ["organization_id", "ddt_id"];
            isOneToOne: false;
            referencedRelation: "ddt_documents";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_lines_item_fk";
            columns: ["delivery_item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ddt_lines_original_same_org";
            columns: ["organization_id", "original_line_id"];
            isOneToOne: false;
            referencedRelation: "ddt_lines";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_lines_product_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      ddt_operation_links: {
        Row: {
          organization_id: string;
          ddt_id: string;
          operation_id: string;
          active: boolean;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          ddt_id: string;
          operation_id: string;
          active?: boolean;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          ddt_id?: string;
          operation_id?: string;
          active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ddt_operation_links_ddt_same_org";
            columns: ["organization_id", "ddt_id"];
            isOneToOne: false;
            referencedRelation: "ddt_documents";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_operation_links_op_same_org";
            columns: ["organization_id", "operation_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "ddt_operation_links_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ddt_series: {
        Row: {
          organization_id: string;
          code: string;
          label: string;
          active: boolean;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          code: string;
          label?: string;
          active?: boolean;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          code?: string;
          label?: string;
          active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ddt_series_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      document_counters: {
        Row: {
          organization_id: string;
          key: string;
          year: number;
          value: number;
        };
        Insert: {
          organization_id: string;
          key: string;
          year: number;
          value?: number;
        };
        Update: {
          organization_id?: string;
          key?: string;
          year?: number;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "document_counters_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      documents: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          category: string;
          site_id: string | null;
          date: string;
          author_id: string | null;
          status: string;
          expiry_date: string | null;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          storage_path: string;
          notes: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          category: string;
          site_id?: string | null;
          date: string;
          author_id?: string | null;
          status?: string;
          expiry_date?: string | null;
          file_name: string;
          mime_type?: string;
          size_bytes?: number;
          storage_path?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          category?: string;
          site_id?: string | null;
          date?: string;
          author_id?: string | null;
          status?: string;
          expiry_date?: string | null;
          file_name?: string;
          mime_type?: string;
          size_bytes?: number;
          storage_path?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "documents_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_author_id_same_org";
            columns: ["organization_id", "author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "documents_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      employees: {
        Row: {
          id: string;
          organization_id: string;
          first_name: string;
          last_name: string;
          job_title: string;
          phone: string;
          email: string;
          site_id: string | null;
          status: string;
          hire_date: string | null;
          skills: string[];
          hourly_cost: number;
          notes: string;
          created_at: string;
          updated_at: string;
          availability: string | null;
          erp_code: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          first_name: string;
          last_name: string;
          job_title?: string;
          phone?: string;
          email?: string;
          site_id?: string | null;
          status?: string;
          hire_date?: string | null;
          skills?: string[];
          hourly_cost?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          availability?: string | null;
          erp_code?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          first_name?: string;
          last_name?: string;
          job_title?: string;
          phone?: string;
          email?: string;
          site_id?: string | null;
          status?: string;
          hire_date?: string | null;
          skills?: string[];
          hourly_cost?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          availability?: string | null;
          erp_code?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "employees_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employees_site_fk";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "employees_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      equipment: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string;
          category: string;
          status: string;
          site_id: string | null;
          responsible_id: string | null;
          purchase_date: string | null;
          next_maintenance: string | null;
          daily_cost: number;
          notes: string;
          created_at: string;
          updated_at: string;
          vehicle_id: string | null;
          active: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          name: string;
          category: string;
          status?: string;
          site_id?: string | null;
          responsible_id?: string | null;
          purchase_date?: string | null;
          next_maintenance?: string | null;
          daily_cost?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          vehicle_id?: string | null;
          active?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          name?: string;
          category?: string;
          status?: string;
          site_id?: string | null;
          responsible_id?: string | null;
          purchase_date?: string | null;
          next_maintenance?: string | null;
          daily_cost?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          vehicle_id?: string | null;
          active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_responsible_id_fkey";
            columns: ["responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_responsible_id_same_org";
            columns: ["organization_id", "responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_vehicle_id_same_org";
            columns: ["organization_id", "vehicle_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      equipment_assignment_log: {
        Row: {
          id: string;
          organization_id: string;
          seq: number;
          number: string;
          kind: string;
          equipment_id: string;
          responsible_id: string | null;
          vehicle_id: string | null;
          site_id: string | null;
          prev_responsible_id: string | null;
          prev_vehicle_id: string | null;
          prev_site_id: string | null;
          equipment_label: string;
          responsible_label: string;
          vehicle_label: string;
          site_label: string;
          prev_responsible_label: string;
          prev_vehicle_label: string;
          prev_site_label: string;
          cancels_id: string | null;
          note: string;
          created_by: string | null;
          created_by_label: string;
          created_at: string;
          operation_key: string;
          content_hash: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          seq?: number;
          number: string;
          kind: string;
          equipment_id: string;
          responsible_id?: string | null;
          vehicle_id?: string | null;
          site_id?: string | null;
          prev_responsible_id?: string | null;
          prev_vehicle_id?: string | null;
          prev_site_id?: string | null;
          equipment_label?: string;
          responsible_label?: string;
          vehicle_label?: string;
          site_label?: string;
          prev_responsible_label?: string;
          prev_vehicle_label?: string;
          prev_site_label?: string;
          cancels_id?: string | null;
          note?: string;
          created_by?: string | null;
          created_by_label?: string;
          created_at?: string;
          operation_key: string;
          content_hash: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          seq?: number;
          number?: string;
          kind?: string;
          equipment_id?: string;
          responsible_id?: string | null;
          vehicle_id?: string | null;
          site_id?: string | null;
          prev_responsible_id?: string | null;
          prev_vehicle_id?: string | null;
          prev_site_id?: string | null;
          equipment_label?: string;
          responsible_label?: string;
          vehicle_label?: string;
          site_label?: string;
          prev_responsible_label?: string;
          prev_vehicle_label?: string;
          prev_site_label?: string;
          cancels_id?: string | null;
          note?: string;
          created_by?: string | null;
          created_by_label?: string;
          created_at?: string;
          operation_key?: string;
          content_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_assignment_log_cancels_same_org";
            columns: ["organization_id", "cancels_id"];
            isOneToOne: false;
            referencedRelation: "equipment_assignment_log";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_equipment_same_org";
            columns: ["organization_id", "equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_prev_responsible_same_org";
            columns: ["organization_id", "prev_responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_prev_site_same_org";
            columns: ["organization_id", "prev_site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_prev_vehicle_same_org";
            columns: ["organization_id", "prev_vehicle_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_responsible_same_org";
            columns: ["organization_id", "responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_site_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignment_log_vehicle_same_org";
            columns: ["organization_id", "vehicle_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      equipment_assignments: {
        Row: {
          id: string;
          organization_id: string;
          equipment_id: string;
          site_id: string | null;
          responsible_id: string | null;
          start_date: string;
          end_date: string | null;
          note: string;
          created_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          equipment_id: string;
          site_id?: string | null;
          responsible_id?: string | null;
          start_date: string;
          end_date?: string | null;
          note?: string;
          created_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          equipment_id?: string;
          site_id?: string | null;
          responsible_id?: string | null;
          start_date?: string;
          end_date?: string | null;
          note?: string;
          created_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "equipment_assignments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignments_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignments_equipment_id_fkey";
            columns: ["equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignments_equipment_id_same_org";
            columns: ["organization_id", "equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignments_responsible_id_fkey";
            columns: ["responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignments_responsible_id_same_org";
            columns: ["organization_id", "responsible_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "equipment_assignments_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "equipment_assignments_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      expenses: {
        Row: {
          id: string;
          organization_id: string;
          site_id: string;
          category: string;
          nature: string;
          description: string;
          amount: number;
          date: string;
          supplier_id: string | null;
          document_ref: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          site_id: string;
          category: string;
          nature: string;
          description: string;
          amount: number;
          date: string;
          supplier_id?: string | null;
          document_ref?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          site_id?: string;
          category?: string;
          nature?: string;
          description?: string;
          amount?: number;
          date?: string;
          supplier_id?: string | null;
          document_ref?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "expenses_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "expenses_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_supplier_id_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      location_requests: {
        Row: {
          organization_id: string;
          operation_key: string;
          kind: string;
          content_hash: string;
          profile_id: string | null;
          result: Json;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          operation_key: string;
          kind: string;
          content_hash: string;
          profile_id?: string | null;
          result: Json;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          operation_key?: string;
          kind?: string;
          content_hash?: string;
          profile_id?: string | null;
          result?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "location_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "location_requests_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      material_request_deliveries: {
        Row: {
          id: string;
          request_id: string;
          organization_id: string;
          delivered_at: string;
          warehouse_id: string;
          user_id: string | null;
          note: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          organization_id: string;
          delivered_at?: string;
          warehouse_id: string;
          user_id?: string | null;
          note?: string;
        };
        Update: {
          id?: string;
          request_id?: string;
          organization_id?: string;
          delivered_at?: string;
          warehouse_id?: string;
          user_id?: string | null;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "material_request_deliveries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_deliveries_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_deliveries_request_id_same_org";
            columns: ["organization_id", "request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_deliveries_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_deliveries_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_deliveries_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_deliveries_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      material_request_delivery_lines: {
        Row: {
          delivery_id: string;
          item_id: string;
          organization_id: string;
          quantity: number;
          movement_id: string;
        };
        Insert: {
          delivery_id: string;
          item_id: string;
          organization_id: string;
          quantity: number;
          movement_id: string;
        };
        Update: {
          delivery_id?: string;
          item_id?: string;
          organization_id?: string;
          quantity?: number;
          movement_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "material_request_delivery_lines_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "material_request_deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_delivery_id_same_org";
            columns: ["organization_id", "delivery_id"];
            isOneToOne: false;
            referencedRelation: "material_request_deliveries";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "material_request_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_item_id_same_org";
            columns: ["organization_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "material_request_items";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_movement_id_same_org";
            columns: ["organization_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_delivery_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      material_request_items: {
        Row: {
          id: string;
          request_id: string;
          organization_id: string;
          product_id: string;
          quantity_requested: number;
          quantity_approved: number | null;
          quantity_delivered: number;
          note: string;
        };
        Insert: {
          id?: string;
          request_id: string;
          organization_id: string;
          product_id: string;
          quantity_requested: number;
          quantity_approved?: number | null;
          quantity_delivered?: number;
          note?: string;
        };
        Update: {
          id?: string;
          request_id?: string;
          organization_id?: string;
          product_id?: string;
          quantity_requested?: number;
          quantity_approved?: number | null;
          quantity_delivered?: number;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "material_request_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_items_product_id_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_request_items_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_request_items_request_id_same_org";
            columns: ["organization_id", "request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      material_requests: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          site_id: string;
          requester_id: string | null;
          request_date: string;
          needed_by: string;
          priority: string;
          status: string;
          notes: string;
          rejection_reason: string;
          purchase_order_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          site_id: string;
          requester_id?: string | null;
          request_date?: string;
          needed_by: string;
          priority?: string;
          status?: string;
          notes?: string;
          rejection_reason?: string;
          purchase_order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          site_id?: string;
          requester_id?: string | null;
          request_date?: string;
          needed_by?: string;
          priority?: string;
          status?: string;
          notes?: string;
          rejection_reason?: string;
          purchase_order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "material_requests_order_fk";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_requests_purchase_order_id_same_org";
            columns: ["organization_id", "purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_requests_requester_id_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_requests_requester_id_same_org";
            columns: ["organization_id", "requester_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "material_requests_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "material_requests_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      notification_reads: {
        Row: {
          notification_id: string;
          profile_id: string;
          read_at: string;
        };
        Insert: {
          notification_id: string;
          profile_id: string;
          read_at?: string;
        };
        Update: {
          notification_id?: string;
          profile_id?: string;
          read_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "notifications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_reads_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          organization_id: string;
          type: string;
          title: string;
          message: string;
          href: string;
          audience: string[];
          site_id: string | null;
          dedupe_key: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          type: string;
          title: string;
          message?: string;
          href?: string;
          audience: string[];
          site_id?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          type?: string;
          title?: string;
          message?: string;
          href?: string;
          audience?: string[];
          site_id?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          vat_number: string;
          address: string;
          city: string;
          phone: string;
          email: string;
          created_at: string;
          legal_name: string;
          fiscal_code: string;
          legal_address: string;
          operating_address: string;
          logo_path: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          vat_number?: string;
          address?: string;
          city?: string;
          phone?: string;
          email?: string;
          created_at?: string;
          legal_name?: string;
          fiscal_code?: string;
          legal_address?: string;
          operating_address?: string;
          logo_path?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          vat_number?: string;
          address?: string;
          city?: string;
          phone?: string;
          email?: string;
          created_at?: string;
          legal_name?: string;
          fiscal_code?: string;
          legal_address?: string;
          operating_address?: string;
          logo_path?: string | null;
        };
        Relationships: [];
      };
      photos: {
        Row: {
          id: string;
          organization_id: string;
          site_id: string;
          report_id: string | null;
          issue_id: string | null;
          caption: string;
          file_name: string;
          storage_path: string;
          size_bytes: number;
          width: number | null;
          height: number | null;
          uploaded_by: string | null;
          taken_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          site_id: string;
          report_id?: string | null;
          issue_id?: string | null;
          caption?: string;
          file_name: string;
          storage_path?: string;
          size_bytes?: number;
          width?: number | null;
          height?: number | null;
          uploaded_by?: string | null;
          taken_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          site_id?: string;
          report_id?: string | null;
          issue_id?: string | null;
          caption?: string;
          file_name?: string;
          storage_path?: string;
          size_bytes?: number;
          width?: number | null;
          height?: number | null;
          uploaded_by?: string | null;
          taken_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "photos_issue_id_fkey";
            columns: ["issue_id"];
            isOneToOne: false;
            referencedRelation: "site_issues";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_issue_id_same_org";
            columns: ["organization_id", "issue_id"];
            isOneToOne: false;
            referencedRelation: "site_issues";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "photos_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "photos_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "photos_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_uploaded_by_same_org";
            columns: ["organization_id", "uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      procurement_events: {
        Row: {
          id: string;
          organization_id: string;
          request_id: string | null;
          order_id: string | null;
          at: string;
          user_id: string | null;
          label: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          request_id?: string | null;
          order_id?: string | null;
          at?: string;
          user_id?: string | null;
          label: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          request_id?: string | null;
          order_id?: string | null;
          at?: string;
          user_id?: string | null;
          label?: string;
        };
        Relationships: [
          {
            foreignKeyName: "procurement_events_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "procurement_events_order_id_same_org";
            columns: ["organization_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "procurement_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "procurement_events_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "procurement_events_request_id_same_org";
            columns: ["organization_id", "request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "procurement_events_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "procurement_events_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      product_categories: {
        Row: {
          id: string;
          organization_id: string;
          parent_id: string | null;
          name: string;
          active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          parent_id?: string | null;
          name: string;
          active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          parent_id?: string | null;
          name?: string;
          active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_categories_parent_same_org";
            columns: ["organization_id", "parent_id"];
            isOneToOne: false;
            referencedRelation: "product_categories";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      product_locations: {
        Row: {
          id: string;
          organization_id: string;
          product_id: string;
          warehouse_id: string;
          location_id: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          product_id: string;
          warehouse_id: string;
          location_id: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          product_id?: string;
          warehouse_id?: string;
          location_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_locations_location_same_warehouse";
            columns: ["organization_id", "warehouse_id", "location_id"];
            isOneToOne: false;
            referencedRelation: "warehouse_locations";
            referencedColumns: ["organization_id", "warehouse_id", "id"];
          },
          {
            foreignKeyName: "product_locations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_locations_product_id_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      products: {
        Row: {
          id: string;
          organization_id: string;
          sku: string;
          name: string;
          category: string;
          description: string;
          unit: string;
          min_stock: number;
          unit_cost: number;
          supplier_id: string | null;
          location: string;
          active: boolean;
          created_at: string;
          updated_at: string;
          category_id: string | null;
          subcategory_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          sku: string;
          name: string;
          category?: string;
          description?: string;
          unit: string;
          min_stock?: number;
          unit_cost?: number;
          supplier_id?: string | null;
          location?: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
          category_id?: string | null;
          subcategory_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          sku?: string;
          name?: string;
          category?: string;
          description?: string;
          unit?: string;
          min_stock?: number;
          unit_cost?: number;
          supplier_id?: string | null;
          location?: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
          category_id?: string | null;
          subcategory_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_same_org";
            columns: ["organization_id", "category_id"];
            isOneToOne: false;
            referencedRelation: "product_categories";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "products_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_subcategory_same_org";
            columns: ["organization_id", "subcategory_id"];
            isOneToOne: false;
            referencedRelation: "product_categories";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "products_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_supplier_id_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          user_id: string | null;
          organization_id: string;
          full_name: string;
          email: string;
          role: string;
          employee_id: string | null;
          title: string;
          active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          organization_id: string;
          full_name: string;
          email?: string;
          role: string;
          employee_id?: string | null;
          title?: string;
          active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          organization_id?: string;
          full_name?: string;
          email?: string;
          role?: string;
          employee_id?: string | null;
          title?: string;
          active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "profiles_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_order_deliveries: {
        Row: {
          id: string;
          order_id: string;
          organization_id: string;
          delivered_at: string;
          ddt_number: string;
          warehouse_id: string;
          user_id: string | null;
          note: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          organization_id: string;
          delivered_at?: string;
          ddt_number?: string;
          warehouse_id: string;
          user_id?: string | null;
          note?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          organization_id?: string;
          delivered_at?: string;
          ddt_number?: string;
          warehouse_id?: string;
          user_id?: string | null;
          note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_deliveries_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_order_id_same_org";
            columns: ["organization_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_deliveries_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      purchase_order_delivery_lines: {
        Row: {
          delivery_id: string;
          item_id: string;
          organization_id: string;
          quantity: number;
          movement_id: string;
        };
        Insert: {
          delivery_id: string;
          item_id: string;
          organization_id: string;
          quantity: number;
          movement_id: string;
        };
        Update: {
          delivery_id?: string;
          item_id?: string;
          organization_id?: string;
          quantity?: number;
          movement_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_delivery_lines_delivery_id_fkey";
            columns: ["delivery_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_deliveries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_delivery_id_same_org";
            columns: ["organization_id", "delivery_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_deliveries";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_item_id_same_org";
            columns: ["organization_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_items";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_movement_id_same_org";
            columns: ["organization_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_delivery_lines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_order_items: {
        Row: {
          id: string;
          order_id: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          unit_price: number;
          quantity_received: number;
        };
        Insert: {
          id?: string;
          order_id: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          unit_price: number;
          quantity_received?: number;
        };
        Update: {
          id?: string;
          order_id?: string;
          organization_id?: string;
          product_id?: string;
          quantity?: number;
          unit_price?: number;
          quantity_received?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_order_id_same_org";
            columns: ["organization_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_order_items_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_product_id_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      purchase_orders: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          supplier_id: string;
          site_id: string | null;
          request_id: string | null;
          order_date: string;
          expected_date: string;
          status: string;
          notes: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          supplier_id: string;
          site_id?: string | null;
          request_id?: string | null;
          order_date?: string;
          expected_date: string;
          status?: string;
          notes?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          supplier_id?: string;
          site_id?: string | null;
          request_id?: string | null;
          order_date?: string;
          expected_date?: string;
          status?: string;
          notes?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_orders_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_request_id_same_org";
            columns: ["organization_id", "request_id"];
            isOneToOne: false;
            referencedRelation: "material_requests";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_orders_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      registry_operations: {
        Row: {
          id: string;
          organization_id: string;
          operation_key: string;
          kind: string;
          content_hash: string;
          entity_id: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          operation_key: string;
          kind: string;
          content_hash: string;
          entity_id?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          operation_key?: string;
          kind?: string;
          content_hash?: string;
          entity_id?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "registry_operations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "registry_operations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      report_return_regularizations: {
        Row: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          line_id: string;
          movement_id: string;
          from_warehouse_id: string;
          to_warehouse_id: string;
          quantity: number;
          reason: string;
          profile_id: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          line_id: string;
          movement_id: string;
          from_warehouse_id: string;
          to_warehouse_id: string;
          quantity: number;
          reason: string;
          profile_id?: string | null;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          operation_key?: string;
          report_id?: string;
          line_id?: string;
          movement_id?: string;
          from_warehouse_id?: string;
          to_warehouse_id?: string;
          quantity?: number;
          reason?: string;
          profile_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "report_return_regularizations_from_same_org";
            columns: ["organization_id", "from_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "report_return_regularizations_movement_same_org";
            columns: ["organization_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "report_return_regularizations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_return_regularizations_report_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "report_return_regularizations_to_same_org";
            columns: ["organization_id", "to_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      report_save_requests: {
        Row: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          content_hash: string;
          profile_id: string;
          result: Json;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          content_hash: string;
          profile_id: string;
          result: Json;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          operation_key?: string;
          report_id?: string;
          content_hash?: string;
          profile_id?: string;
          result?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "report_save_requests_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_save_requests_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_save_requests_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
        ];
      };
      report_submissions: {
        Row: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          movements: number;
          submitted_by: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          operation_key: string;
          report_id: string;
          movements?: number;
          submitted_by?: string | null;
          created_at?: string;
        };
        Update: {
          organization_id?: string;
          operation_key?: string;
          report_id?: string;
          movements?: number;
          submitted_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "report_submissions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_submissions_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "report_submissions_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      site_assignments: {
        Row: {
          id: string;
          organization_id: string;
          employee_id: string;
          site_id: string | null;
          start_date: string;
          end_date: string | null;
          note: string;
          created_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          employee_id: string;
          site_id?: string | null;
          start_date: string;
          end_date?: string | null;
          note?: string;
          created_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          employee_id?: string;
          site_id?: string | null;
          start_date?: string;
          end_date?: string | null;
          note?: string;
          created_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "site_assignments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_assignments_created_by_same_org";
            columns: ["organization_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "site_assignments_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_assignments_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "site_assignments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_assignments_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_assignments_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      site_issues: {
        Row: {
          id: string;
          organization_id: string;
          site_id: string;
          title: string;
          description: string;
          severity: string;
          status: string;
          reported_by: string | null;
          report_id: string | null;
          created_at: string;
          resolved_at: string | null;
          resolved_by: string | null;
          resolution_note: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          site_id: string;
          title: string;
          description?: string;
          severity: string;
          status?: string;
          reported_by?: string | null;
          report_id?: string | null;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolution_note?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          site_id?: string;
          title?: string;
          description?: string;
          severity?: string;
          status?: string;
          reported_by?: string | null;
          report_id?: string | null;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          resolution_note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "site_issues_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_issues_report_fk";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_issues_report_id_same_org";
            columns: ["organization_id", "report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "site_issues_reported_by_fkey";
            columns: ["reported_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_issues_reported_by_same_org";
            columns: ["organization_id", "reported_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "site_issues_resolved_by_fkey";
            columns: ["resolved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_issues_resolved_by_same_org";
            columns: ["organization_id", "resolved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "site_issues_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "site_issues_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      sites: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string;
          client: string;
          address: string;
          city: string;
          description: string;
          start_date: string;
          expected_end_date: string;
          budget: number;
          contract_value: number | null;
          foreman_id: string | null;
          status: string;
          progress: number;
          notes: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
          erp_code: string | null;
          erp: Json | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          name: string;
          client: string;
          address: string;
          city: string;
          description?: string;
          start_date: string;
          expected_end_date: string;
          budget?: number;
          contract_value?: number | null;
          foreman_id?: string | null;
          status?: string;
          progress?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          erp_code?: string | null;
          erp?: Json | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          name?: string;
          client?: string;
          address?: string;
          city?: string;
          description?: string;
          start_date?: string;
          expected_end_date?: string;
          budget?: number;
          contract_value?: number | null;
          foreman_id?: string | null;
          status?: string;
          progress?: number;
          notes?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
          erp_code?: string | null;
          erp?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "sites_foreman_id_fkey";
            columns: ["foreman_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sites_foreman_id_same_org";
            columns: ["organization_id", "foreman_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "sites_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_counts: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          warehouse_id: string;
          employee_id: string | null;
          user_id: string | null;
          count_key: string;
          lines: Json;
          occurred_at: string;
          client_recorded_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          warehouse_id: string;
          employee_id?: string | null;
          user_id?: string | null;
          count_key: string;
          lines: Json;
          occurred_at?: string;
          client_recorded_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          warehouse_id?: string;
          employee_id?: string | null;
          user_id?: string | null;
          count_key?: string;
          lines?: Json;
          occurred_at?: string;
          client_recorded_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_counts_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_counts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_counts_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_counts_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          id: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          type: string;
          occurred_at: string;
          user_id: string | null;
          from_warehouse_id: string | null;
          to_warehouse_id: string | null;
          site_id: string | null;
          supplier_id: string | null;
          reason: string;
          document_ref: string;
          unit_cost: number;
          source_type: string;
          source_id: string | null;
          operation_key: string;
          created_at: string;
          operation_id: string | null;
          employee_id: string | null;
          client_recorded_at: string | null;
          seq: number;
        };
        Insert: {
          id?: string;
          organization_id: string;
          product_id: string;
          quantity: number;
          type: string;
          occurred_at?: string;
          user_id?: string | null;
          from_warehouse_id?: string | null;
          to_warehouse_id?: string | null;
          site_id?: string | null;
          supplier_id?: string | null;
          reason?: string;
          document_ref?: string;
          unit_cost?: number;
          source_type: string;
          source_id?: string | null;
          operation_key: string;
          created_at?: string;
          operation_id?: string | null;
          employee_id?: string | null;
          client_recorded_at?: string | null;
          seq?: number;
        };
        Update: {
          id?: string;
          organization_id?: string;
          product_id?: string;
          quantity?: number;
          type?: string;
          occurred_at?: string;
          user_id?: string | null;
          from_warehouse_id?: string | null;
          to_warehouse_id?: string | null;
          site_id?: string | null;
          supplier_id?: string | null;
          reason?: string;
          document_ref?: string;
          unit_cost?: number;
          source_type?: string;
          source_id?: string | null;
          operation_key?: string;
          created_at?: string;
          operation_id?: string | null;
          employee_id?: string | null;
          client_recorded_at?: string | null;
          seq?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_from_warehouse_id_fkey";
            columns: ["from_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_from_warehouse_id_same_org";
            columns: ["organization_id", "from_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_operation_id_same_org";
            columns: ["organization_id", "operation_id"];
            isOneToOne: false;
            referencedRelation: "stock_operations";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_product_id_same_org";
            columns: ["organization_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_supplier_id_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_to_warehouse_id_fkey";
            columns: ["to_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_to_warehouse_id_same_org";
            columns: ["organization_id", "to_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      stock_operations: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          kind: string;
          from_warehouse_id: string | null;
          to_warehouse_id: string | null;
          site_id: string | null;
          supplier_id: string | null;
          employee_id: string | null;
          plate_snapshot: string | null;
          note: string;
          reason: string;
          document_ref: string;
          user_id: string | null;
          operation_key: string;
          occurred_at: string;
          client_recorded_at: string | null;
          created_at: string;
          count_id: string | null;
          adjustment_reason: string | null;
          origin: string;
          erp: Json | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          kind: string;
          from_warehouse_id?: string | null;
          to_warehouse_id?: string | null;
          site_id?: string | null;
          supplier_id?: string | null;
          employee_id?: string | null;
          plate_snapshot?: string | null;
          note?: string;
          reason?: string;
          document_ref?: string;
          user_id?: string | null;
          operation_key: string;
          occurred_at?: string;
          client_recorded_at?: string | null;
          created_at?: string;
          count_id?: string | null;
          adjustment_reason?: string | null;
          origin?: string;
          erp?: Json | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          kind?: string;
          from_warehouse_id?: string | null;
          to_warehouse_id?: string | null;
          site_id?: string | null;
          supplier_id?: string | null;
          employee_id?: string | null;
          plate_snapshot?: string | null;
          note?: string;
          reason?: string;
          document_ref?: string;
          user_id?: string | null;
          operation_key?: string;
          occurred_at?: string;
          client_recorded_at?: string | null;
          created_at?: string;
          count_id?: string | null;
          adjustment_reason?: string | null;
          origin?: string;
          erp?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_operations_count_id_same_org";
            columns: ["organization_id", "count_id"];
            isOneToOne: false;
            referencedRelation: "stock_counts";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_from_warehouse_id_same_org";
            columns: ["organization_id", "from_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_operations_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_supplier_id_same_org";
            columns: ["organization_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_to_warehouse_id_same_org";
            columns: ["organization_id", "to_warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "stock_operations_user_id_same_org";
            columns: ["organization_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      suppliers: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          contact_name: string;
          phone: string;
          email: string;
          address: string;
          city: string;
          vat_number: string;
          categories: string[];
          notes: string;
          active: boolean;
          created_at: string;
          updated_at: string;
          code: string;
          payment_terms: string;
          iban: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          contact_name?: string;
          phone?: string;
          email?: string;
          address?: string;
          city?: string;
          vat_number?: string;
          categories?: string[];
          notes?: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
          code?: string;
          payment_terms?: string;
          iban?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          contact_name?: string;
          phone?: string;
          email?: string;
          address?: string;
          city?: string;
          vat_number?: string;
          categories?: string[];
          notes?: string;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
          code?: string;
          payment_terms?: string;
          iban?: string;
        };
        Relationships: [
          {
            foreignKeyName: "suppliers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      warehouse_locations: {
        Row: {
          id: string;
          organization_id: string;
          warehouse_id: string;
          parent_id: string | null;
          name: string;
          active: boolean;
          created_at: string;
          deactivated_with: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          warehouse_id: string;
          parent_id?: string | null;
          name: string;
          active?: boolean;
          created_at?: string;
          deactivated_with?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          warehouse_id?: string;
          parent_id?: string | null;
          name?: string;
          active?: boolean;
          created_at?: string;
          deactivated_with?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "warehouse_locations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouse_locations_parent_same_warehouse";
            columns: ["organization_id", "warehouse_id", "parent_id"];
            isOneToOne: false;
            referencedRelation: "warehouse_locations";
            referencedColumns: ["organization_id", "warehouse_id", "id"];
          },
          {
            foreignKeyName: "warehouse_locations_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      warehouse_members: {
        Row: {
          id: string;
          organization_id: string;
          warehouse_id: string;
          employee_id: string;
          added_at: string;
          added_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          warehouse_id: string;
          employee_id: string;
          added_at?: string;
          added_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          warehouse_id?: string;
          employee_id?: string;
          added_at?: string;
          added_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "warehouse_members_added_by_fkey";
            columns: ["added_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouse_members_employee_id_same_org";
            columns: ["organization_id", "employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "warehouse_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouse_members_warehouse_id_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      warehouse_renames: {
        Row: {
          id: string;
          organization_id: string;
          warehouse_id: string;
          old_name: string;
          old_address: string;
          new_name: string;
          new_address: string;
          changed_at: string;
          profile_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          warehouse_id: string;
          old_name: string;
          old_address: string;
          new_name: string;
          new_address: string;
          changed_at?: string;
          profile_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          warehouse_id?: string;
          old_name?: string;
          old_address?: string;
          new_name?: string;
          new_address?: string;
          changed_at?: string;
          profile_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "warehouse_renames_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouse_renames_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouse_renames_warehouse_same_org";
            columns: ["organization_id", "warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      warehouses: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          code: string;
          address: string;
          is_main: boolean;
          kind: string;
          active: boolean;
          closed_at: string | null;
          created_at: string;
          responsible_employee_id: string | null;
          plate: string | null;
          site_id: string | null;
          equipment_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          code: string;
          address?: string;
          is_main?: boolean;
          kind?: string;
          active?: boolean;
          closed_at?: string | null;
          created_at?: string;
          responsible_employee_id?: string | null;
          plate?: string | null;
          site_id?: string | null;
          equipment_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          code?: string;
          address?: string;
          is_main?: boolean;
          kind?: string;
          active?: boolean;
          closed_at?: string | null;
          created_at?: string;
          responsible_employee_id?: string | null;
          plate?: string | null;
          site_id?: string | null;
          equipment_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "warehouses_equipment_id_same_org";
            columns: ["organization_id", "equipment_id"];
            isOneToOne: false;
            referencedRelation: "equipment";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "warehouses_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warehouses_responsible_employee_id_same_org";
            columns: ["organization_id", "responsible_employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "warehouses_site_id_same_org";
            columns: ["organization_id", "site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      work_entries: {
        Row: {
          id: string;
          organization_id: string;
          number: string;
          site_id: string;
          activity_id: string;
          employee_id: string;
          author_id: string;
          date: string;
          description: string;
          hours: number;
          progress_before: number;
          progress_after: number;
          warehouse_id: string | null;
          materials: Json;
          photo_ids: string[];
          notes: string;
          status: string;
          correction_reason: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          report_id: string | null;
          operation_key: string;
          content_hash: string;
          event_seq: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number: string;
          site_id: string;
          activity_id: string;
          employee_id: string;
          author_id: string;
          date?: string;
          description: string;
          hours: number;
          progress_before: number;
          progress_after: number;
          warehouse_id?: string | null;
          materials?: Json;
          photo_ids?: string[];
          notes?: string;
          status?: string;
          correction_reason?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          report_id?: string | null;
          operation_key: string;
          content_hash: string;
          event_seq?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string;
          site_id?: string;
          activity_id?: string;
          employee_id?: string;
          author_id?: string;
          date?: string;
          description?: string;
          hours?: number;
          progress_before?: number;
          progress_after?: number;
          warehouse_id?: string | null;
          materials?: Json;
          photo_ids?: string[];
          notes?: string;
          status?: string;
          correction_reason?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          report_id?: string | null;
          operation_key?: string;
          content_hash?: string;
          event_seq?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_entries_activity_id_fkey";
            columns: ["activity_id"];
            isOneToOne: false;
            referencedRelation: "activities";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_site_id_fkey";
            columns: ["site_id"];
            isOneToOne: false;
            referencedRelation: "sites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entries_warehouse_id_fkey";
            columns: ["warehouse_id"];
            isOneToOne: false;
            referencedRelation: "warehouses";
            referencedColumns: ["id"];
          },
        ];
      };
      work_entry_events: {
        Row: {
          id: string;
          organization_id: string;
          work_entry_id: string;
          seq: number;
          at: string;
          profile_id: string;
          action: string;
          note: string;
          before: Json | null;
          after: Json | null;
          report_id: string | null;
          event_key: string;
          content_hash: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          work_entry_id: string;
          seq: number;
          at?: string;
          profile_id: string;
          action: string;
          note?: string;
          before?: Json | null;
          after?: Json | null;
          report_id?: string | null;
          event_key: string;
          content_hash: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          work_entry_id?: string;
          seq?: number;
          at?: string;
          profile_id?: string;
          action?: string;
          note?: string;
          before?: Json | null;
          after?: Json | null;
          report_id?: string | null;
          event_key?: string;
          content_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "work_entry_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entry_events_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entry_events_report_id_fkey";
            columns: ["report_id"];
            isOneToOne: false;
            referencedRelation: "daily_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_entry_events_work_entry_id_fkey";
            columns: ["work_entry_id"];
            isOneToOne: false;
            referencedRelation: "work_entries";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      api_overview: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      assign_and_consume: {
        Args: { p: Json };
        Returns: Json;
      };
      assign_employee_site: {
        Args: { p: Json };
        Returns: Json;
      };
      cancel_assignment: {
        Args: { p: Json };
        Returns: Json;
      };
      cancel_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      close_warehouse: {
        Args: { p_warehouse: string };
        Returns: boolean;
      };
      create_api_key: {
        Args: { p: Json };
        Returns: Json;
      };
      create_employee: {
        Args: { p: Json };
        Returns: Json;
      };
      create_equipment: {
        Args: { p: Json };
        Returns: Json;
      };
      create_location: {
        Args: { p_warehouse: string; p_parent: string; p_name: string };
        Returns: string;
      };
      create_product_category: {
        Args: { p_parent: string; p_name: string };
        Returns: string;
      };
      create_site: {
        Args: { p: Json };
        Returns: Json;
      };
      create_supplier: {
        Args: { p: Json };
        Returns: Json;
      };
      create_warehouse: {
        Args: { p_warehouse: Json };
        Returns: string;
      };
      ddt_field_suggestions: {
        Args: { p_field: string; p_query?: string };
        Returns: { value: string }[];
      };
      ddt_operation_defaults: {
        Args: { p_operation: string };
        Returns: Json;
      };
      ddt_party_suggestions: {
        Args: { p_role: string; p_query?: string };
        Returns: { name: string; address: string; vat: string; place: string; source: string }[];
      };
      ddt_site_products: {
        Args: { p_site: string; p_query?: string };
        Returns: { product_id: string; code: string; description: string; unit: string; requested: number; delivered: number }[];
      };
      delete_location: {
        Args: { p: Json };
        Returns: Json;
      };
      deliver_material_request: {
        Args: { p_request: string; p_warehouse: string; p_lines: Json; p_note: string; p_operation_key: string };
        Returns: number;
      };
      employee_costs: {
        Args: Record<PropertyKey, never>;
        Returns: { employee_id: string; hourly_cost: number }[];
      };
      employee_private: {
        Args: Record<PropertyKey, never>;
        Returns: { employee_id: string; status: string; hire_date: string; notes: string }[];
      };
      equipment_costs: {
        Args: Record<PropertyKey, never>;
        Returns: { equipment_id: string; daily_cost: number }[];
      };
      erp_codes: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      import_initial_inventory: {
        Args: { p_payload: Json };
        Returns: Json;
      };
      import_initial_inventory_v2: {
        Args: { p_payload: Json };
        Returns: Json;
      };
      issue_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      issue_operation_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      link_account: {
        Args: { p: Json };
        Returns: Json;
      };
      location_delete_preview: {
        Args: { p_location: string };
        Returns: Json;
      };
      move_location: {
        Args: { p: Json };
        Returns: Json;
      };
      movement_costs: {
        Args: { p_after_seq?: number };
        Returns: { movement_id: string; seq: number; unit_cost: number }[];
      };
      my_equipment: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; code: string; name: string; category: string; status: string; responsible_id: string; site_id: string; site_label: string; vehicle_id: string; vehicle_label: string }[];
      };
      people_directory: {
        Args: Record<PropertyKey, never>;
        Returns: { profile_id: string; employee_id: string; display_name: string; role: string }[];
      };
      product_costs: {
        Args: Record<PropertyKey, never>;
        Returns: { product_id: string; unit_cost: number }[];
      };
      product_min_stock: {
        Args: Record<PropertyKey, never>;
        Returns: { product_id: string; min_stock: number }[];
      };
      receive_purchase_order: {
        Args: { p_order: string; p_warehouse: string; p_ddt: string; p_lines: Json; p_note: string; p_operation_key: string };
        Returns: number;
      };
      receive_purchase_order_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      register_assignment: {
        Args: { p: Json };
        Returns: Json;
      };
      register_incoming_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      register_operation_client_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      register_stock_count: {
        Args: { p_count: Json };
        Returns: Json;
      };
      register_stock_movement: {
        Args: { p_movement: Json };
        Returns: string;
      };
      register_stock_operation: {
        Args: { p_operation: Json };
        Returns: Json;
      };
      register_stock_operation_with_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      register_work_entry: {
        Args: { p: Json };
        Returns: Json;
      };
      regularize_report_return: {
        Args: { p: Json };
        Returns: Json;
      };
      rename_location: {
        Args: { p_location: string; p_name: string };
        Returns: boolean;
      };
      rename_product_category: {
        Args: { p_category: string; p_name: string };
        Returns: boolean;
      };
      rename_warehouse: {
        Args: { p_warehouse: string; p_name: string; p_address: string };
        Returns: boolean;
      };
      reopen_daily_report: {
        Args: { p_report: string };
        Returns: undefined;
      };
      report_material_sources: {
        Args: { p_site: string; p_report?: string };
        Returns: { warehouse_id: string; warehouse_name: string; warehouse_kind: string; plate: string; responsible_employee_id: string; responsible_name: string; product_id: string; available: number; is_member: boolean }[];
      };
      return_destinations: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; name: string; kind: string }[];
      };
      return_to_supplier: {
        Args: { p: Json };
        Returns: Json;
      };
      review_daily_report: {
        Args: { p_report: string; p_decision: string; p_reason?: string };
        Returns: undefined;
      };
      review_work_entry: {
        Args: { p: Json };
        Returns: Json;
      };
      revoke_api_key: {
        Args: { p: Json };
        Returns: Json;
      };
      save_daily_report: {
        Args: { p: Json };
        Returns: Json;
      };
      save_daily_report_with_work: {
        Args: { p: Json; p_work_entry_ids: string[]; p_operation_key: string };
        Returns: Json;
      };
      save_ddt_draft: {
        Args: { p: Json };
        Returns: Json;
      };
      save_operation_ddt: {
        Args: { p: Json };
        Returns: Json;
      };
      set_api_writes: {
        Args: { p: Json };
        Returns: Json;
      };
      set_ddt_attachment: {
        Args: { p: Json };
        Returns: Json;
      };
      set_ddt_credit_note: {
        Args: { p: Json };
        Returns: Json;
      };
      set_employee_erp_code: {
        Args: { p: Json };
        Returns: Json;
      };
      set_equipment_active: {
        Args: { p: Json };
        Returns: Json;
      };
      set_location_active: {
        Args: { p_location: string; p_active: boolean };
        Returns: boolean;
      };
      set_product_category_active: {
        Args: { p_category: string; p_active: boolean };
        Returns: boolean;
      };
      set_product_location: {
        Args: { p_product: string; p_warehouse: string; p_location: string };
        Returns: undefined;
      };
      set_profile_active: {
        Args: { p: Json };
        Returns: Json;
      };
      set_profile_role: {
        Args: { p: Json };
        Returns: Json;
      };
      set_site_erp_code: {
        Args: { p: Json };
        Returns: Json;
      };
      set_site_status: {
        Args: { p: Json };
        Returns: Json;
      };
      set_supplier_active: {
        Args: { p: Json };
        Returns: Json;
      };
      set_warehouse_responsible: {
        Args: { p_warehouse: string; p_employee: string };
        Returns: undefined;
      };
      site_financials: {
        Args: Record<PropertyKey, never>;
        Returns: { site_id: string; budget: number; contract_value: number }[];
      };
      stock_levels: {
        Args: Record<PropertyKey, never>;
        Returns: { product_id: string; warehouse_id: string; quantity: number }[];
      };
      submit_daily_report: {
        Args: { p_report: string };
        Returns: number;
      };
      submit_daily_report_once: {
        Args: { p_report: string; p_operation_key: string };
        Returns: Json;
      };
      supplier_private: {
        Args: Record<PropertyKey, never>;
        Returns: { supplier_id: string; payment_terms: string; iban: string }[];
      };
      update_activity_progress: {
        Args: { p_activity: string; p_status: string; p_progress: number; p_add_hours?: number };
        Returns: undefined;
      };
      update_company_profile: {
        Args: { p: Json };
        Returns: Json;
      };
      update_employee: {
        Args: { p: Json };
        Returns: Json;
      };
      update_equipment: {
        Args: { p: Json };
        Returns: Json;
      };
      update_site: {
        Args: { p: Json };
        Returns: Json;
      };
      update_site_status: {
        Args: { p_site: string; p_status: string; p_progress: number };
        Returns: undefined;
      };
      update_supplier: {
        Args: { p: Json };
        Returns: Json;
      };
      update_work_entry: {
        Args: { p: Json };
        Returns: Json;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type RpcName = keyof PublicSchema["Functions"];
