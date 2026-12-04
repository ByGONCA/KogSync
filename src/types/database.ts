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
      email_drafts: {
        Row: {
          ai_indexable: boolean
          approval_note: string
          approved_at: string | null
          approved_by: string | null
          body_text: string
          cc_addresses: string[]
          created_at: string
          created_by: string
          id: string
          provider: string
          reviewer_id: string | null
          sent_at: string | null
          status: string
          subject: string
          thread_id: string | null
          to_addresses: string[]
          updated_at: string
          visibility: string
          workspace_id: string
        }
        Insert: {
          ai_indexable?: boolean
          approval_note?: string
          approved_at?: string | null
          approved_by?: string | null
          body_text?: string
          cc_addresses?: string[]
          created_at?: string
          created_by?: string
          id?: string
          provider: string
          reviewer_id?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          thread_id?: string | null
          to_addresses?: string[]
          updated_at?: string
          visibility?: string
          workspace_id: string
        }
        Update: {
          ai_indexable?: boolean
          approval_note?: string
          approved_at?: string | null
          approved_by?: string | null
          body_text?: string
          cc_addresses?: string[]
          created_at?: string
          created_by?: string
          id?: string
          provider?: string
          reviewer_id?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          thread_id?: string | null
          to_addresses?: string[]
          updated_at?: string
          visibility?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      email_followups: {
        Row: {
          created_at: string
          draft_id: string | null
          id: string
          kind: string
          note: string
          provider: string
          remind_at: string
          status: string
          thread_id: string
          thread_subject: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          draft_id?: string | null
          id?: string
          kind: string
          note?: string
          provider: string
          remind_at: string
          status?: string
          thread_id: string
          thread_subject?: string
          updated_at?: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          draft_id?: string | null
          id?: string
          kind?: string
          note?: string
          provider?: string
          remind_at?: string
          status?: string
          thread_id?: string
          thread_subject?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_followups_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "email_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_followups_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_database_rows: {
        Row: {
          cells: Json
          created_at: string
          created_by: string
          database_id: string
          id: string
          position: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          cells?: Json
          created_at?: string
          created_by?: string
          database_id: string
          id?: string
          position?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          cells?: Json
          created_at?: string
          created_by?: string
          database_id?: string
          id?: string
          position?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_database_rows_database_id_fkey"
            columns: ["database_id"]
            isOneToOne: false
            referencedRelation: "knowledge_databases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_database_rows_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_databases: {
        Row: {
          ai_indexable: boolean
          columns: Json
          created_at: string
          created_by: string
          default_view: string
          id: string
          page_id: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          ai_indexable?: boolean
          columns?: Json
          created_at?: string
          created_by?: string
          default_view?: string
          id?: string
          page_id?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          ai_indexable?: boolean
          columns?: Json
          created_at?: string
          created_by?: string
          default_view?: string
          id?: string
          page_id?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_databases_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "knowledge_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_databases_workspace_id_fkey"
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
          ai_indexable: boolean
          content: string
          cover_url: string | null
          created_at: string
          created_by: string
          excerpt: string
          folder_id: string | null
          icon: string | null
          id: string
          starred: boolean
          title: string
          updated_at: string
          verified_at: string | null
          verified_by: string | null
          verified_until: string | null
          visibility: string
          workspace_id: string
        }
        Insert: {
          ai_indexable?: boolean
          content?: string
          cover_url?: string | null
          created_at?: string
          created_by?: string
          excerpt?: string
          folder_id?: string | null
          icon?: string | null
          id?: string
          starred?: boolean
          title: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          verified_until?: string | null
          visibility?: string
          workspace_id: string
        }
        Update: {
          ai_indexable?: boolean
          content?: string
          cover_url?: string | null
          created_at?: string
          created_by?: string
          excerpt?: string
          folder_id?: string | null
          icon?: string | null
          id?: string
          starred?: boolean
          title?: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          verified_until?: string | null
          visibility?: string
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
      page_approvals: {
        Row: {
          created_at: string
          decided_at: string | null
          decision_note: string
          id: string
          page_id: string
          requested_by: string
          reviewer_id: string | null
          status: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decision_note?: string
          id?: string
          page_id: string
          requested_by?: string
          reviewer_id?: string | null
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decision_note?: string
          id?: string
          page_id?: string
          requested_by?: string
          reviewer_id?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_approvals_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "knowledge_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_approvals_workspace_id_fkey"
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
      resource_share_links: {
        Row: {
          access_level: string
          created_at: string
          created_by: string
          expires_at: string
          id: string
          label: string
          last_accessed_at: string | null
          resource_id: string
          resource_type: string
          revoked_at: string | null
          token_hash: string
          workspace_id: string
        }
        Insert: {
          access_level?: string
          created_at?: string
          created_by?: string
          expires_at: string
          id?: string
          label?: string
          last_accessed_at?: string | null
          resource_id: string
          resource_type: string
          revoked_at?: string | null
          token_hash: string
          workspace_id: string
        }
        Update: {
          access_level?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          label?: string
          last_accessed_at?: string | null
          resource_id?: string
          resource_type?: string
          revoked_at?: string | null
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_share_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          ai_indexable: boolean
          assignee_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          description: string
          due_at: string | null
          id: string
          priority: string
          source_id: string | null
          source_type: string
          status: string
          tags: string[]
          title: string
          updated_at: string
          visibility: string
          workspace_id: string
        }
        Insert: {
          ai_indexable?: boolean
          assignee_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by: string
          description?: string
          due_at?: string | null
          id?: string
          priority?: string
          source_id?: string | null
          source_type?: string
          status?: string
          tags?: string[]
          title: string
          updated_at?: string
          visibility?: string
          workspace_id: string
        }
        Update: {
          ai_indexable?: boolean
          assignee_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string
          due_at?: string | null
          id?: string
          priority?: string
          source_id?: string | null
          source_type?: string
          status?: string
          tags?: string[]
          title?: string
          updated_at?: string
          visibility?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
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
      workspace_availability_blocks: {
        Row: {
          all_day: boolean
          block_type: string
          created_at: string
          end_at: string
          id: string
          room_name: string | null
          start_at: string
          title: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          all_day?: boolean
          block_type: string
          created_at?: string
          end_at: string
          id?: string
          room_name?: string | null
          start_at: string
          title: string
          updated_at?: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          all_day?: boolean
          block_type?: string
          created_at?: string
          end_at?: string
          id?: string
          room_name?: string | null
          start_at?: string
          title?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_availability_blocks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_calendar_items: {
        Row: {
          ai_indexable: boolean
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
          ai_indexable?: boolean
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
          ai_indexable?: boolean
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
      fx_rate_cache: {
        Row: {
          base_currency: string
          fetched_at: string
          quote_currency: string
          rate: number
        }
        Insert: {
          base_currency: string
          fetched_at?: string
          quote_currency: string
          rate: number
        }
        Update: {
          base_currency?: string
          fetched_at?: string
          quote_currency?: string
          rate?: number
        }
        Relationships: []
      }
      workspace_finance_reconciliations: {
        Row: {
          confidence: number
          created_at: string
          created_by: string | null
          id: string
          linked_item_id: string
          match_reason: string
          primary_item_id: string
          status: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          confidence?: number
          created_at?: string
          created_by?: string | null
          id?: string
          linked_item_id: string
          match_reason?: string
          primary_item_id: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          confidence?: number
          created_at?: string
          created_by?: string | null
          id?: string
          linked_item_id?: string
          match_reason?: string
          primary_item_id?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_finance_settings: {
        Row: {
          auto_sync_interval_minutes: number
          created_at: string
          default_range: string
          fx_mode: string
          manual_fx_rates: Json
          monthly_revenue_target: number | null
          primary_currency: string
          show_multi_currency: boolean
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          auto_sync_interval_minutes?: number
          created_at?: string
          default_range?: string
          fx_mode?: string
          manual_fx_rates?: Json
          monthly_revenue_target?: number | null
          primary_currency?: string
          show_multi_currency?: boolean
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          auto_sync_interval_minutes?: number
          created_at?: string
          default_range?: string
          fx_mode?: string
          manual_fx_rates?: Json
          monthly_revenue_target?: number | null
          primary_currency?: string
          show_multi_currency?: boolean
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_integration_items: {
        Row: {
          ai_indexable: boolean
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
          ai_indexable?: boolean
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
          ai_indexable?: boolean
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
      workspace_member_roles: {
        Row: {
          assigned_by: string | null
          created_at: string
          role_id: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          assigned_by?: string | null
          created_at?: string
          role_id: string
          user_id: string
          workspace_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          role_id?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_roles: {
        Row: {
          color: string
          created_at: string
          id: string
          is_default: boolean
          name: string
          permissions: Json
          position: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          permissions?: Json
          position?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          permissions?: Json
          position?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_visibility_rules: {
        Row: {
          allowed_role_ids: string[]
          allowed_user_ids: string[]
          created_at: string
          denied_role_ids: string[]
          denied_user_ids: string[]
          id: string
          mode: string
          target_key: string
          target_type: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          allowed_role_ids?: string[]
          allowed_user_ids?: string[]
          created_at?: string
          denied_role_ids?: string[]
          denied_user_ids?: string[]
          id?: string
          mode?: string
          target_key: string
          target_type: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          allowed_role_ids?: string[]
          allowed_user_ids?: string[]
          created_at?: string
          denied_role_ids?: string[]
          denied_user_ids?: string[]
          id?: string
          mode?: string
          target_key?: string
          target_type?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: []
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
          auto_sync_enabled: boolean
          config: Json
          created_at: string
          display_label: string | null
          external_account_id: string | null
          id: string
          last_error: string | null
          last_sync_error: string | null
          last_synced_at: string | null
          last_verified_at: string | null
          next_sync_at: string | null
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
          auto_sync_enabled?: boolean
          config?: Json
          created_at?: string
          display_label?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_sync_error?: string | null
          last_synced_at?: string | null
          last_verified_at?: string | null
          next_sync_at?: string | null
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
          auto_sync_enabled?: boolean
          config?: Json
          created_at?: string
          display_label?: string | null
          external_account_id?: string | null
          id?: string
          last_error?: string | null
          last_sync_error?: string | null
          last_synced_at?: string | null
          last_verified_at?: string | null
          next_sync_at?: string | null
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
          ai_indexable: boolean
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
          ai_indexable?: boolean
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
          ai_indexable?: boolean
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
      get_shared_page_by_token: {
        Args: { p_token_hash: string }
        Returns: {
          access_level: string
          content: string
          expires_at: string
          title: string
          updated_at: string
        }[]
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
export type WorkspaceRoleRow = Database["public"]["Tables"]["workspace_roles"]["Row"];
export type WorkspaceMemberRoleRow = Database["public"]["Tables"]["workspace_member_roles"]["Row"];
export type WorkspaceVisibilityRuleRow = Database["public"]["Tables"]["workspace_visibility_rules"]["Row"];
export type WorkspaceFinanceSettingsRow = Database["public"]["Tables"]["workspace_finance_settings"]["Row"];
