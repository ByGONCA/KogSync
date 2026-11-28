export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_credit_ledger: {
        Row: {
          actor_user_id: string | null
          available_delta: number
          balance_after: number
          created_at: string
          entry_type: string
          execution_id: string | null
          id: string
          idempotency_key: string
          metadata: Json
          reserved_after: number
          reserved_delta: number
          workspace_id: string
        }
        Insert: {
          actor_user_id?: string | null
          available_delta: number
          balance_after: number
          created_at?: string
          entry_type: string
          execution_id?: string | null
          id?: string
          idempotency_key: string
          metadata?: Json
          reserved_after: number
          reserved_delta?: number
          workspace_id: string
        }
        Update: {
          actor_user_id?: string | null
          available_delta?: number
          balance_after?: number
          created_at?: string
          entry_type?: string
          execution_id?: string | null
          id?: string
          idempotency_key?: string
          metadata?: Json
          reserved_after?: number
          reserved_delta?: number
          workspace_id?: string
        }
        Relationships: []
      }
      ai_credit_reservations: {
        Row: {
          created_at: string
          execution_id: string
          id: string
          idempotency_key: string
          last_heartbeat_at: string
          lease_expires_at: string
          model_id: string
          provider_id: string
          reserved_microcredits: number
          settled_at: string | null
          settled_microcredits: number
          status: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          execution_id: string
          id?: string
          idempotency_key: string
          last_heartbeat_at?: string
          lease_expires_at: string
          model_id: string
          provider_id: string
          reserved_microcredits: number
          settled_at?: string | null
          settled_microcredits?: number
          status?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          execution_id?: string
          id?: string
          idempotency_key?: string
          last_heartbeat_at?: string
          lease_expires_at?: string
          model_id?: string
          provider_id?: string
          reserved_microcredits?: number
          settled_at?: string | null
          settled_microcredits?: number
          status?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: []
      }
      ai_usage_executions: {
        Row: {
          assistant_message_id: string | null
          cached_input_tokens: number | null
          completed_at: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          estimated_provider_cost_usd: number | null
          final_credit_charge_microcredits: number
          funding_mode: string
          id: string
          input_tokens: number | null
          metadata: Json
          model_id: string
          output_tokens: number | null
          provider_id: string
          provider_usage: Json | null
          reasoning_tokens: number | null
          status: string
          thread_id: string | null
          total_tokens: number | null
          user_id: string
          user_message_id: string | null
          workspace_id: string
        }
        Insert: {
          assistant_message_id?: string | null
          cached_input_tokens?: number | null
          completed_at?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          estimated_provider_cost_usd?: number | null
          final_credit_charge_microcredits?: number
          funding_mode: string
          id: string
          input_tokens?: number | null
          metadata?: Json
          model_id: string
          output_tokens?: number | null
          provider_id: string
          provider_usage?: Json | null
          reasoning_tokens?: number | null
          status: string
          thread_id?: string | null
          total_tokens?: number | null
          user_id: string
          user_message_id?: string | null
          workspace_id: string
        }
        Update: {
          assistant_message_id?: string | null
          cached_input_tokens?: number | null
          completed_at?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          estimated_provider_cost_usd?: number | null
          final_credit_charge_microcredits?: number
          funding_mode?: string
          id?: string
          input_tokens?: number | null
          metadata?: Json
          model_id?: string
          output_tokens?: number | null
          provider_id?: string
          provider_usage?: Json | null
          reasoning_tokens?: number | null
          status?: string
          thread_id?: string | null
          total_tokens?: number | null
          user_id?: string
          user_message_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_credit_balances: {
        Row: {
          available_credits: number
          lifetime_consumed_credits: number
          lifetime_granted_credits: number
          reserved_credits: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          available_credits?: number
          lifetime_consumed_credits?: number
          lifetime_granted_credits?: number
          reserved_credits?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          available_credits?: number
          lifetime_consumed_credits?: number
          lifetime_granted_credits?: number
          reserved_credits?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: []
      }
      ai_messages: {
        Row: {
          agent_id: string
          content: string
          created_at: string
          id: string
          model_id: string | null
          provider_id: string | null
          role: string
          scope_label: string
          sources: Json
          thread_id: string
          usage: Json | null
          workspace_id: string
        }
        Insert: {
          agent_id?: string
          content: string
          created_at?: string
          id?: string
          model_id?: string | null
          provider_id?: string | null
          role: string
          scope_label?: string
          sources?: Json
          thread_id: string
          usage?: Json | null
          workspace_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          created_at?: string
          id?: string
          model_id?: string | null
          provider_id?: string | null
          role?: string
          scope_label?: string
          sources?: Json
          thread_id?: string
          usage?: Json | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_messages_thread_ws_fkey"
            columns: ["thread_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "ai_threads"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "ai_messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_threads: {
        Row: {
          agent_id: string
          created_at: string
          created_by: string
          id: string
          selected_context_ids: Json
          title: string
          updated_at: string
          use_everything: boolean
          workspace_id: string
        }
        Insert: {
          agent_id?: string
          created_at?: string
          created_by?: string
          id?: string
          selected_context_ids?: Json
          title: string
          updated_at?: string
          use_everything?: boolean
          workspace_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          created_by?: string
          id?: string
          selected_context_ids?: Json
          title?: string
          updated_at?: string
          use_everything?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_threads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_widgets: {
        Row: {
          config: Json
          created_at: string
          created_by: string
          data_source: string
          id: string
          position: number
          span: number
          subtitle: string | null
          title: string
          updated_at: string
          widget_type: string
          workspace_id: string
        }
        Insert: {
          config?: Json
          created_at?: string
          created_by?: string
          data_source?: string
          id?: string
          position?: number
          span?: number
          subtitle?: string | null
          title: string
          updated_at?: string
          widget_type: string
          workspace_id: string
        }
        Update: {
          config?: Json
          created_at?: string
          created_by?: string
          data_source?: string
          id?: string
          position?: number
          span?: number
          subtitle?: string | null
          title?: string
          updated_at?: string
          widget_type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dashboard_widgets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_folders: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          id: string
          name: string
          parent_id: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          name: string
          parent_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_folders_parent_ws_fkey"
            columns: ["parent_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "knowledge_folders"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "knowledge_folders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_pages: {
        Row: {
          content: string
          created_at: string
          created_by: string
          excerpt: string
          folder_id: string | null
          id: string
          starred: boolean
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          content?: string
          created_at?: string
          created_by?: string
          excerpt?: string
          folder_id?: string | null
          id?: string
          starred?: boolean
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          content?: string
          created_at?: string
          created_by?: string
          excerpt?: string
          folder_id?: string | null
          id?: string
          starred?: boolean
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_pages_folder_ws_fkey"
            columns: ["folder_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "knowledge_folders"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "knowledge_pages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_states: {
        Row: {
          code_verifier: string
          created_at: string
          expires_at: string
          extra_config: Json
          provider_id: string
          redirect_after: string
          state_hash: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          code_verifier: string
          created_at?: string
          expires_at: string
          extra_config?: Json
          provider_id: string
          redirect_after?: string
          state_hash: string
          user_id: string
          workspace_id: string
        }
        Update: {
          code_verifier?: string
          created_at?: string
          expires_at?: string
          extra_config?: Json
          provider_id?: string
          redirect_after?: string
          state_hash?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_buckets: {
        Row: {
          attempts: number
          bucket_key: string
          expires_at: string
          window_start: string
        }
        Insert: {
          attempts?: number
          bucket_key: string
          expires_at: string
          window_start?: string
        }
        Update: {
          attempts?: number
          bucket_key?: string
          expires_at?: string
          window_start?: string
        }
        Relationships: []
      }
      workspace_ai_credentials: {
        Row: {
          created_at: string
          encrypted_key: string
          id: string
          key_hint: string
          provider_id: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          encrypted_key: string
          id?: string
          key_hint: string
          provider_id: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          encrypted_key?: string
          id?: string
          key_hint?: string
          provider_id?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_ai_credentials_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_calendar_items: {
        Row: {
          all_day: boolean
          created_at: string
          created_by: string
          description: string
          end_at: string | null
          id: string
          item_type: string
          location: string | null
          meeting_url: string | null
          start_at: string
          status: string
          title: string
          updated_at: string
          visibility: string
          workspace_id: string
        }
        Insert: {
          all_day?: boolean
          created_at?: string
          created_by: string
          description?: string
          end_at?: string | null
          id?: string
          item_type?: string
          location?: string | null
          meeting_url?: string | null
          start_at: string
          status?: string
          title: string
          updated_at?: string
          visibility?: string
          workspace_id: string
        }
        Update: {
          all_day?: boolean
          created_at?: string
          created_by?: string
          description?: string
          end_at?: string | null
          id?: string
          item_type?: string
          location?: string | null
          meeting_url?: string | null
          start_at?: string
          status?: string
          title?: string
          updated_at?: string
          visibility?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_calendar_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_integration_items: {
        Row: {
          author_or_sender: string | null
          content_hash: string
          created_at: string
          excerpt: string
          external_id: string
          id: string
          integration_id: string
          metadata: Json
          occurred_at: string | null
          owner_user_id: string
          provider_id: string
          resource_type: string
          source_url: string | null
          title: string
          updated_at: string
          visibility: string
          workspace_id: string
        }
        Insert: {
          author_or_sender?: string | null
          content_hash: string
          created_at?: string
          excerpt?: string
          external_id: string
          id?: string
          integration_id: string
          metadata?: Json
          occurred_at?: string | null
          owner_user_id: string
          provider_id: string
          resource_type: string
          source_url?: string | null
          title: string
          updated_at?: string
          visibility?: string
          workspace_id: string
        }
        Update: {
          author_or_sender?: string | null
          content_hash?: string
          created_at?: string
          excerpt?: string
          external_id?: string
          id?: string
          integration_id?: string
          metadata?: Json
          occurred_at?: string | null
          owner_user_id?: string
          provider_id?: string
          resource_type?: string
          source_url?: string | null
          title?: string
          updated_at?: string
          visibility?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_integration_items_ws_fkey"
            columns: ["integration_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspace_integrations"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "workspace_integration_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_integration_secrets: {
        Row: {
          encrypted_access_token: string | null
          encrypted_refresh_token: string | null
          encrypted_webhook_secret: string | null
          integration_id: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          encrypted_access_token?: string | null
          encrypted_refresh_token?: string | null
          encrypted_webhook_secret?: string | null
          integration_id: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          encrypted_access_token?: string | null
          encrypted_refresh_token?: string | null
          encrypted_webhook_secret?: string | null
          integration_id?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_integration_secrets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_integration_secrets_ws_fkey"
            columns: ["integration_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspace_integrations"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      workspace_integrations: {
        Row: {
          auth_type: string
          config: Json
          created_at: string
          display_label: string | null
          external_account_id: string | null
          id: string
          last_error: string | null
          last_sync_error: string | null
          last_synced_at: string | null
          last_verified_at: string | null
          provider_id: string
          refresh_lock_owner: string | null
          refresh_lock_until: string | null
          scopes: string[]
          status: string
          sync_cursor: string | null
          sync_status: string
          synced_item_count: number
          token_expires_at: string | null
          token_hint: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          auth_type: string
          config?: Json
          created_at?: string
          display_label?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_sync_error?: string | null
          last_synced_at?: string | null
          last_verified_at?: string | null
          provider_id: string
          refresh_lock_owner?: string | null
          refresh_lock_until?: string | null
          scopes?: string[]
          status?: string
          sync_cursor?: string | null
          sync_status?: string
          synced_item_count?: number
          token_expires_at?: string | null
          token_hint?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          auth_type?: string
          config?: Json
          created_at?: string
          display_label?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_sync_error?: string | null
          last_synced_at?: string | null
          last_verified_at?: string | null
          provider_id?: string
          refresh_lock_owner?: string | null
          refresh_lock_until?: string | null
          scopes?: string[]
          status?: string
          sync_cursor?: string | null
          sync_status?: string
          synced_item_count?: number
          token_expires_at?: string | null
          token_hint?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_integrations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_memberships: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["workspace_role"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_memberships_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_metric_snapshots: {
        Row: {
          id: string
          metadata: Json
          metric_key: string
          period_label: string
          period_order: number
          recorded_at: string
          secondary_value: number | null
          value: number
          workspace_id: string
        }
        Insert: {
          id?: string
          metadata?: Json
          metric_key: string
          period_label: string
          period_order?: number
          recorded_at?: string
          secondary_value?: number | null
          value?: number
          workspace_id: string
        }
        Update: {
          id?: string
          metadata?: Json
          metric_key?: string
          period_label?: string
          period_order?: number
          recorded_at?: string
          secondary_value?: number | null
          value?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_metric_snapshots_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_whiteboards: {
        Row: {
          board_data: Json
          category: string
          content_hash: string
          created_at: string
          created_by: string
          element_count: number
          id: string
          starred: boolean
          title: string
          updated_at: string
          visibility: string
          workspace_id: string
        }
        Insert: {
          board_data?: Json
          category?: string
          content_hash?: string
          created_at?: string
          created_by: string
          element_count?: number
          id?: string
          starred?: boolean
          title: string
          updated_at?: string
          visibility?: string
          workspace_id: string
        }
        Update: {
          board_data?: Json
          category?: string
          content_hash?: string
          created_at?: string
          created_by?: string
          element_count?: number
          id?: string
          starred?: boolean
          title?: string
          updated_at?: string
          visibility?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_whiteboards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      reorder_dashboard_widgets: {
        Args: {
          p_ordered_ids: string[];
          p_workspace_id: string;
        };
        Returns: undefined;
      };
      grant_or_adjust_ai_credits: {
        Args: {
          p_actor_user_id: string | null
          p_amount_microcredits: number
          p_entry_type: string
          p_execution_id?: string | null
          p_idempotency_key: string
          p_metadata?: Json
          p_workspace_id: string
        }
        Returns: {
          available_credits: number
          error_code: string | null
          ok: boolean
          reserved_credits: number
        }[]
      }
      heartbeat_ai_credit_reservation: {
        Args: {
          p_execution_id: string
          p_lease_seconds?: number
        }
        Returns: boolean
      }
      reconcile_abandoned_ai_reservations: {
        Args: {
          p_limit?: number
        }
        Returns: number
      }
      release_ai_credit_reservation: {
        Args: {
          p_execution_id: string
          p_idempotency_key: string
          p_metadata?: Json
          p_reason?: string
          p_require_expired?: boolean
        }
        Returns: {
          available_credits: number
          ok: boolean
          released_microcredits: number
          reserved_credits: number
        }[]
      }
      reserve_ai_credits: {
        Args: {
          p_estimated_microcredits: number
          p_execution_id: string
          p_idempotency_key: string
          p_lease_seconds?: number
          p_metadata?: Json
          p_model_id: string
          p_provider_id: string
          p_user_id: string
          p_workspace_id: string
        }
        Returns: {
          available_credits: number
          error_code: string | null
          ok: boolean
          reservation_id: string | null
          reserved_credits: number
        }[]
      }
      settle_ai_credit_reservation: {
        Args: {
          p_actual_microcredits: number
          p_execution_id: string
          p_idempotency_key: string
          p_metadata?: Json
        }
        Returns: {
          available_credits: number
          charged_microcredits: number
          error_code: string | null
          ok: boolean
          released_microcredits: number
          reserved_credits: number
        }[]
      }
      acquire_integration_refresh_lock: {
        Args: {
          p_lock_owner: string
          p_provider_id: string
          p_ttl_seconds?: number
          p_workspace_id: string
        }
        Returns: boolean
      }
      acquire_integration_sync_lock: {
        Args: {
          p_provider_id: string
          p_stale_seconds?: number
          p_workspace_id: string
        }
        Returns: boolean
      }
      check_rate_limit_rpc: {
        Args: {
          p_key: string
          p_max_attempts: number
          p_window_seconds: number
        }
        Returns: {
          allowed: boolean
          retry_after_seconds: number
        }[]
      }
      create_workspace: {
        Args: { workspace_name: string; workspace_slug: string }
        Returns: string
      }
      get_workspace_overview_stats: {
        Args: { target_workspace_id: string }
        Returns: Json
      }
      is_workspace_member: {
        Args: { target_workspace_id: string }
        Returns: boolean
      }
      is_workspace_owner: {
        Args: { target_workspace_id: string }
        Returns: boolean
      }
      provision_personal_workspace: {
        Args: { user_email: string; user_id: string }
        Returns: string
      }
      release_integration_refresh_lock: {
        Args: {
          p_lock_owner: string
          p_provider_id: string
          p_workspace_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      workspace_role: "owner" | "member"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      workspace_role: ["owner", "member"],
    },
  },
} as const

export type Workspace = Database["public"]["Tables"]["workspaces"]["Row"];
export type WorkspaceMembership = Database["public"]["Tables"]["workspace_memberships"]["Row"];
export type DashboardWidgetRow = Database["public"]["Tables"]["dashboard_widgets"]["Row"];
export type WorkspaceMetricSnapshotRow = Database["public"]["Tables"]["workspace_metric_snapshots"]["Row"];
export type AiThreadRow = Database["public"]["Tables"]["ai_threads"]["Row"];
export type AiMessageRow = Database["public"]["Tables"]["ai_messages"]["Row"];
export type WorkspaceAiCredentialRow = Database["public"]["Tables"]["workspace_ai_credentials"]["Row"];
export type WorkspaceIntegrationRow = Database["public"]["Tables"]["workspace_integrations"]["Row"];
export type WorkspaceIntegrationSecretRow = Database["public"]["Tables"]["workspace_integration_secrets"]["Row"];
export type OAuthStateRow = Database["public"]["Tables"]["oauth_states"]["Row"];
