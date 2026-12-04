
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "access_log": {
                  Row: {
                    "action": Database["public"]['Enums']["access_action"] | null,"actor_id": string | null,"created_at": string,"field_name": string | null,"hash": string,"id": number,"org_id": string,"prev_hash": string,"reason": string | null,"subject_employee_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action"?: Database["public"]['Enums']["access_action"] | null,"actor_id"?: string | null,"created_at"?: string,"field_name"?: string | null,"hash": string,"id"?: number,"org_id": string,"prev_hash": string,"reason"?: string | null,"subject_employee_id"?: string | null
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["access_action"] | null,"actor_id"?: string | null,"created_at"?: string,"field_name"?: string | null,"hash"?: string,"id"?: number,"org_id"?: string,"prev_hash"?: string,"reason"?: string | null,"subject_employee_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "access_log_org_id_actor_id_fkey"
      columns: ["org_id","actor_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "access_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "access_log_org_id_subject_employee_id_fkey"
      columns: ["org_id","subject_employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"action_tokens": {
                  Row: {
                    "created_at": string,"expires_at": string,"id": string,"org_id": string,"purpose": string,"recipient_employee_id": string,"revoked_at": string | null,"subject_id": string,"token_hash": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at": string,"id"?: string,"org_id": string,"purpose": string,"recipient_employee_id": string,"revoked_at"?: string | null,"subject_id": string,"token_hash": string,"used_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"id"?: string,"org_id"?: string,"purpose"?: string,"recipient_employee_id"?: string,"revoked_at"?: string | null,"subject_id"?: string,"token_hash"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "action_tokens_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "action_tokens_org_id_recipient_employee_id_fkey"
      columns: ["org_id","recipient_employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"attendance": {
                  Row: {
                    "date": string,"employee_id": string,"id": string,"org_id": string,"source": Database["public"]['Enums']["source_type"] | null,"status": Database["public"]['Enums']["attendance_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"employee_id": string,"id"?: string,"org_id": string,"source"?: Database["public"]['Enums']["source_type"] | null,"status": Database["public"]['Enums']["attendance_status"]
                  }
                  Update: {
                    "date"?: string,"employee_id"?: string,"id"?: string,"org_id"?: string,"source"?: Database["public"]['Enums']["source_type"] | null,"status"?: Database["public"]['Enums']["attendance_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendance_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "attendance_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string | null,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"entity": string | null,"entity_id": string | null,"hash": string,"id": number,"org_id": string,"prev_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action"?: string | null,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"hash": string,"id"?: number,"org_id": string,"prev_hash": string
                  }
                  Update: {
                    "action"?: string | null,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"hash"?: string,"id"?: number,"org_id"?: string,"prev_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_org_id_actor_id_fkey"
      columns: ["org_id","actor_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "audit_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"change_requests": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"employee_id": string,"field_name": string,"id": string,"new_value_enc": string | null,"new_value_hash": string | null,"new_value_last4": string | null,"new_value_plain": string | null,"org_id": string,"requested_via": Database["public"]['Enums']["source_type"] | null,"status": Database["public"]['Enums']["change_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"employee_id": string,"field_name": string,"id"?: string,"new_value_enc"?: string | null,"new_value_hash"?: string | null,"new_value_last4"?: string | null,"new_value_plain"?: string | null,"org_id": string,"requested_via"?: Database["public"]['Enums']["source_type"] | null,"status"?: Database["public"]['Enums']["change_status"]
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"employee_id"?: string,"field_name"?: string,"id"?: string,"new_value_enc"?: string | null,"new_value_hash"?: string | null,"new_value_last4"?: string | null,"new_value_plain"?: string | null,"org_id"?: string,"requested_via"?: Database["public"]['Enums']["source_type"] | null,"status"?: Database["public"]['Enums']["change_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "change_requests_org_id_decided_by_fkey"
      columns: ["org_id","decided_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "change_requests_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "change_requests_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"delegations": {
                  Row: {
                    "approver_id": string,"delegate_id": string,"end_date": string,"id": string,"org_id": string,"start_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approver_id": string,"delegate_id": string,"end_date": string,"id"?: string,"org_id": string,"start_date": string
                  }
                  Update: {
                    "approver_id"?: string,"delegate_id"?: string,"end_date"?: string,"id"?: string,"org_id"?: string,"start_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delegations_org_id_approver_id_fkey"
      columns: ["org_id","approver_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "delegations_org_id_delegate_id_fkey"
      columns: ["org_id","delegate_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "delegations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"departments": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"org_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "departments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_sensitive": {
                  Row: {
                    "aadhaar_enc": string | null,"aadhaar_last4": string | null,"bank_account_enc": string | null,"bank_account_hash": string | null,"bank_account_last4": string | null,"employee_id": string,"ifsc": string | null,"org_id": string,"pan_enc": string | null,"pan_hash": string | null,"pan_last4": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aadhaar_enc"?: string | null,"aadhaar_last4"?: string | null,"bank_account_enc"?: string | null,"bank_account_hash"?: string | null,"bank_account_last4"?: string | null,"employee_id": string,"ifsc"?: string | null,"org_id": string,"pan_enc"?: string | null,"pan_hash"?: string | null,"pan_last4"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "aadhaar_enc"?: string | null,"aadhaar_last4"?: string | null,"bank_account_enc"?: string | null,"bank_account_hash"?: string | null,"bank_account_last4"?: string | null,"employee_id"?: string,"ifsc"?: string | null,"org_id"?: string,"pan_enc"?: string | null,"pan_hash"?: string | null,"pan_last4"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_sensitive_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "employee_sensitive_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "address": string | null,"created_at": string,"date_of_birth": string | null,"date_of_exit": string | null,"date_of_joining": string | null,"department_id": string | null,"designation": string | null,"email": string | null,"emergency_contact_name": string | null,"emergency_contact_phone": string | null,"employee_code": string | null,"full_name": string,"gender": string | null,"id": string,"location": string | null,"manager_id": string | null,"org_id": string,"phone": string | null,"status": Database["public"]['Enums']["employee_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"date_of_exit"?: string | null,"date_of_joining"?: string | null,"department_id"?: string | null,"designation"?: string | null,"email"?: string | null,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"employee_code"?: string | null,"full_name": string,"gender"?: string | null,"id"?: string,"location"?: string | null,"manager_id"?: string | null,"org_id": string,"phone"?: string | null,"status"?: Database["public"]['Enums']["employee_status"],"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"date_of_exit"?: string | null,"date_of_joining"?: string | null,"department_id"?: string | null,"designation"?: string | null,"email"?: string | null,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"employee_code"?: string | null,"full_name"?: string,"gender"?: string | null,"id"?: string,"location"?: string | null,"manager_id"?: string | null,"org_id"?: string,"phone"?: string | null,"status"?: Database["public"]['Enums']["employee_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_org_id_department_id_fkey"
      columns: ["org_id","department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "employees_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_org_id_manager_id_fkey"
      columns: ["org_id","manager_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"field_provenance": {
                  Row: {
                    "confidence": Database["public"]['Enums']["confidence"] | null,"employee_id": string,"field_name": string,"id": string,"org_id": string,"source": Database["public"]['Enums']["source_type"],"source_ref": Json | null,"updated_at": string,"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confidence"?: Database["public"]['Enums']["confidence"] | null,"employee_id": string,"field_name": string,"id"?: string,"org_id": string,"source": Database["public"]['Enums']["source_type"],"source_ref"?: Json | null,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Update: {
                    "confidence"?: Database["public"]['Enums']["confidence"] | null,"employee_id"?: string,"field_name"?: string,"id"?: string,"org_id"?: string,"source"?: Database["public"]['Enums']["source_type"],"source_ref"?: Json | null,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_provenance_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "field_provenance_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"holidays": {
                  Row: {
                    "date": string,"id": string,"name": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"id"?: string,"name": string,"org_id": string
                  }
                  Update: {
                    "date"?: string,"id"?: string,"name"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "holidays_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"import_batches": {
                  Row: {
                    "column_mapping": Json | null,"completed_at": string | null,"created_at": string,"id": string,"org_id": string,"stats": Json | null,"status": Database["public"]['Enums']["batch_status"],"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "column_mapping"?: Json | null,"completed_at"?: string | null,"created_at"?: string,"id"?: string,"org_id": string,"stats"?: Json | null,"status"?: Database["public"]['Enums']["batch_status"],"uploaded_by"?: string | null
                  }
                  Update: {
                    "column_mapping"?: Json | null,"completed_at"?: string | null,"created_at"?: string,"id"?: string,"org_id"?: string,"stats"?: Json | null,"status"?: Database["public"]['Enums']["batch_status"],"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_batches_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_batches_org_id_uploaded_by_fkey"
      columns: ["org_id","uploaded_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"import_files": {
                  Row: {
                    "batch_id": string,"created_at": string,"file_name": string,"id": string,"kind": string | null,"mime_type": string | null,"org_id": string,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"created_at"?: string,"file_name": string,"id"?: string,"kind"?: string | null,"mime_type"?: string | null,"org_id": string,"storage_path": string
                  }
                  Update: {
                    "batch_id"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"kind"?: string | null,"mime_type"?: string | null,"org_id"?: string,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_files_org_id_batch_id_fkey"
      columns: ["org_id","batch_id"]
isOneToOne: false
      referencedRelation: "import_batches"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "import_files_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"import_rows": {
                  Row: {
                    "batch_id": string,"cluster_key": string | null,"created_at": string,"file_id": string,"id": string,"match_score": number | null,"matched_employee_id": string | null,"normalized": Json | null,"org_id": string,"raw": Json | null,"row_number": number,"status": Database["public"]['Enums']["row_status"],"validation_errors": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"cluster_key"?: string | null,"created_at"?: string,"file_id": string,"id"?: string,"match_score"?: number | null,"matched_employee_id"?: string | null,"normalized"?: Json | null,"org_id": string,"raw"?: Json | null,"row_number": number,"status"?: Database["public"]['Enums']["row_status"],"validation_errors"?: Json | null
                  }
                  Update: {
                    "batch_id"?: string,"cluster_key"?: string | null,"created_at"?: string,"file_id"?: string,"id"?: string,"match_score"?: number | null,"matched_employee_id"?: string | null,"normalized"?: Json | null,"org_id"?: string,"raw"?: Json | null,"row_number"?: number,"status"?: Database["public"]['Enums']["row_status"],"validation_errors"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_rows_org_id_batch_id_fkey"
      columns: ["org_id","batch_id"]
isOneToOne: false
      referencedRelation: "import_batches"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "import_rows_org_id_file_id_fkey"
      columns: ["org_id","file_id"]
isOneToOne: false
      referencedRelation: "import_files"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "import_rows_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_rows_org_id_matched_employee_id_fkey"
      columns: ["org_id","matched_employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"leave_balances": {
                  Row: {
                    "balance": number,"employee_id": string,"id": string,"leave_type_id": string,"org_id": string,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "balance": number,"employee_id": string,"id"?: string,"leave_type_id": string,"org_id": string,"year": number
                  }
                  Update: {
                    "balance"?: number,"employee_id"?: string,"id"?: string,"leave_type_id"?: string,"org_id"?: string,"year"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_balances_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "leave_balances_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_balances_org_id_leave_type_id_fkey"
      columns: ["org_id","leave_type_id"]
isOneToOne: false
      referencedRelation: "leave_types"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"leave_requests": {
                  Row: {
                    "assigned_at": string | null,"auto_rule_id": string | null,"created_at": string,"current_approver_id": string | null,"days": number,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"employee_id": string,"end_date": string,"escalation_level": number | null,"id": string,"leave_type_id": string,"org_id": string,"reason": string | null,"reminder_sent_at": string | null,"sla_due_at": string | null,"start_date": string,"status": Database["public"]['Enums']["leave_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string | null,"auto_rule_id"?: string | null,"created_at"?: string,"current_approver_id"?: string | null,"days": number,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"employee_id": string,"end_date": string,"escalation_level"?: number | null,"id"?: string,"leave_type_id": string,"org_id": string,"reason"?: string | null,"reminder_sent_at"?: string | null,"sla_due_at"?: string | null,"start_date": string,"status"?: Database["public"]['Enums']["leave_status"],"updated_at"?: string
                  }
                  Update: {
                    "assigned_at"?: string | null,"auto_rule_id"?: string | null,"created_at"?: string,"current_approver_id"?: string | null,"days"?: number,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"employee_id"?: string,"end_date"?: string,"escalation_level"?: number | null,"id"?: string,"leave_type_id"?: string,"org_id"?: string,"reason"?: string | null,"reminder_sent_at"?: string | null,"sla_due_at"?: string | null,"start_date"?: string,"status"?: Database["public"]['Enums']["leave_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_requests_org_id_auto_rule_id_fkey"
      columns: ["org_id","auto_rule_id"]
isOneToOne: false
      referencedRelation: "policy_rules"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "leave_requests_org_id_current_approver_id_fkey"
      columns: ["org_id","current_approver_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "leave_requests_org_id_decided_by_fkey"
      columns: ["org_id","decided_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "leave_requests_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "leave_requests_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_org_id_leave_type_id_fkey"
      columns: ["org_id","leave_type_id"]
isOneToOne: false
      referencedRelation: "leave_types"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"leave_types": {
                  Row: {
                    "annual_quota": number | null,"code": string,"id": string,"name": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "annual_quota"?: number | null,"code": string,"id"?: string,"name": string,"org_id": string
                  }
                  Update: {
                    "annual_quota"?: number | null,"code"?: string,"id"?: string,"name"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_types_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"merge_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"employee_id": string,"id": string,"org_id": string,"row_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"employee_id": string,"id"?: string,"org_id": string,"row_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"employee_id"?: string,"id"?: string,"org_id"?: string,"row_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "merge_log_org_id_actor_id_fkey"
      columns: ["org_id","actor_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "merge_log_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "merge_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_log_org_id_row_id_fkey"
      columns: ["org_id","row_id"]
isOneToOne: false
      referencedRelation: "import_rows"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"channel": Database["public"]['Enums']["notify_channel"],"id": string,"link_url": string | null,"org_id": string,"provider_ref": string | null,"recipient_employee_id": string,"sent_at": string | null,"subject": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"channel": Database["public"]['Enums']["notify_channel"],"id"?: string,"link_url"?: string | null,"org_id": string,"provider_ref"?: string | null,"recipient_employee_id": string,"sent_at"?: string | null,"subject"?: string | null
                  }
                  Update: {
                    "body"?: string | null,"channel"?: Database["public"]['Enums']["notify_channel"],"id"?: string,"link_url"?: string | null,"org_id"?: string,"provider_ref"?: string | null,"recipient_employee_id"?: string,"sent_at"?: string | null,"subject"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_org_id_recipient_employee_id_fkey"
      columns: ["org_id","recipient_employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"nudges": {
                  Row: {
                    "channel": Database["public"]['Enums']["notify_channel"] | null,"employee_id": string,"field_name": string,"id": string,"org_id": string,"responded_at": string | null,"sent_at": string | null,"status": string | null,"token_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "channel"?: Database["public"]['Enums']["notify_channel"] | null,"employee_id": string,"field_name": string,"id"?: string,"org_id": string,"responded_at"?: string | null,"sent_at"?: string | null,"status"?: string | null,"token_id"?: string | null
                  }
                  Update: {
                    "channel"?: Database["public"]['Enums']["notify_channel"] | null,"employee_id"?: string,"field_name"?: string,"id"?: string,"org_id"?: string,"responded_at"?: string | null,"sent_at"?: string | null,"status"?: string | null,"token_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "nudges_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "nudges_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "nudges_org_id_token_id_fkey"
      columns: ["org_id","token_id"]
isOneToOne: false
      referencedRelation: "action_tokens"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"offboarding": {
                  Row: {
                    "access_revoked_at": string | null,"anonymize_after": string | null,"anonymized_at": string | null,"created_at": string,"employee_id": string,"exit_date": string,"org_id": string,"payroll_retain_until": string | null,"scheduled_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_revoked_at"?: string | null,"anonymize_after"?: string | null,"anonymized_at"?: string | null,"created_at"?: string,"employee_id": string,"exit_date": string,"org_id": string,"payroll_retain_until"?: string | null,"scheduled_by"?: string | null
                  }
                  Update: {
                    "access_revoked_at"?: string | null,"anonymize_after"?: string | null,"anonymized_at"?: string | null,"created_at"?: string,"employee_id"?: string,"exit_date"?: string,"org_id"?: string,"payroll_retain_until"?: string | null,"scheduled_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "offboarding_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "offboarding_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offboarding_scheduled_by_fkey"
      columns: ["org_id","scheduled_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"settings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"settings"?: NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"settings"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"payroll_checks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"org_id": string,"period": string,"signature": string | null,"stats": Json | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"period": string,"signature"?: string | null,"stats"?: Json | null,"status": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"period"?: string,"signature"?: string | null,"stats"?: Json | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_checks_org_id_created_by_fkey"
      columns: ["org_id","created_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "payroll_checks_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payroll_exports": {
                  Row: {
                    "check_id": string,"created_at": string,"created_by": string | null,"format": string,"id": string,"org_id": string,"row_count": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "check_id": string,"created_at"?: string,"created_by"?: string | null,"format": string,"id"?: string,"org_id": string,"row_count"?: number | null
                  }
                  Update: {
                    "check_id"?: string,"created_at"?: string,"created_by"?: string | null,"format"?: string,"id"?: string,"org_id"?: string,"row_count"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_exports_org_id_check_id_fkey"
      columns: ["org_id","check_id"]
isOneToOne: false
      referencedRelation: "payroll_checks"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "payroll_exports_org_id_created_by_fkey"
      columns: ["org_id","created_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "payroll_exports_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payroll_flags": {
                  Row: {
                    "check_id": string,"code": string,"created_at": string,"employee_id": string,"fix_url": string | null,"id": string,"issue_key": string | null,"message": string | null,"org_id": string,"overridden_by": string | null,"override_reason": string | null,"resolved": boolean,"severity": Database["public"]['Enums']["flag_severity"]
                  }
                  ComputedFields: never
                  Insert: {
                    "check_id": string,"code": string,"created_at"?: string,"employee_id": string,"fix_url"?: string | null,"id"?: string,"issue_key"?: string | null,"message"?: string | null,"org_id": string,"overridden_by"?: string | null,"override_reason"?: string | null,"resolved"?: boolean,"severity": Database["public"]['Enums']["flag_severity"]
                  }
                  Update: {
                    "check_id"?: string,"code"?: string,"created_at"?: string,"employee_id"?: string,"fix_url"?: string | null,"id"?: string,"issue_key"?: string | null,"message"?: string | null,"org_id"?: string,"overridden_by"?: string | null,"override_reason"?: string | null,"resolved"?: boolean,"severity"?: Database["public"]['Enums']["flag_severity"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_flags_org_id_check_id_fkey"
      columns: ["org_id","check_id"]
isOneToOne: false
      referencedRelation: "payroll_checks"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "payroll_flags_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "payroll_flags_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payroll_flags_org_id_overridden_by_fkey"
      columns: ["org_id","overridden_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"policy_rules": {
                  Row: {
                    "active": boolean | null,"created_at": string,"id": string,"name": string,"org_id": string,"priority": number,"rule": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean | null,"created_at"?: string,"id"?: string,"name": string,"org_id": string,"priority": number,"rule": NonNullable<Json>
                  }
                  Update: {
                    "active"?: boolean | null,"created_at"?: string,"id"?: string,"name"?: string,"org_id"?: string,"priority"?: number,"rule"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "policy_rules_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"disabled": boolean,"employee_id": string | null,"id": string,"org_id": string,"preferred_channel": Database["public"]['Enums']["notify_channel"],"role": Database["public"]['Enums']["app_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"disabled"?: boolean,"employee_id"?: string | null,"id": string,"org_id": string,"preferred_channel"?: Database["public"]['Enums']["notify_channel"],"role"?: Database["public"]['Enums']["app_role"]
                  }
                  Update: {
                    "created_at"?: string,"disabled"?: boolean,"employee_id"?: string | null,"id"?: string,"org_id"?: string,"preferred_channel"?: Database["public"]['Enums']["notify_channel"],"role"?: Database["public"]['Enums']["app_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: true
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "profiles_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"report_queries": {
                  Row: {
                    "actor_id": string,"allowed": boolean,"created_at": string,"id": string,"org_id": string,"question": string | null,"spec": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"allowed": boolean,"created_at"?: string,"id"?: string,"org_id": string,"question"?: string | null,"spec"?: Json | null
                  }
                  Update: {
                    "actor_id"?: string,"allowed"?: boolean,"created_at"?: string,"id"?: string,"org_id"?: string,"question"?: string | null,"spec"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_queries_org_id_actor_id_fkey"
      columns: ["org_id","actor_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "report_queries_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"review_items": {
                  Row: {
                    "batch_id": string,"candidate_employee_id": string | null,"conflicts": Json | null,"created_at": string,"id": string,"org_id": string,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null,"row_id": string,"score": number | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"candidate_employee_id"?: string | null,"conflicts"?: Json | null,"created_at"?: string,"id"?: string,"org_id": string,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"row_id": string,"score"?: number | null,"status": string
                  }
                  Update: {
                    "batch_id"?: string,"candidate_employee_id"?: string | null,"conflicts"?: Json | null,"created_at"?: string,"id"?: string,"org_id"?: string,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"row_id"?: string,"score"?: number | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_items_org_id_batch_id_fkey"
      columns: ["org_id","batch_id"]
isOneToOne: false
      referencedRelation: "import_batches"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "review_items_org_id_candidate_employee_id_fkey"
      columns: ["org_id","candidate_employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "review_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_items_org_id_resolved_by_fkey"
      columns: ["org_id","resolved_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "review_items_org_id_row_id_fkey"
      columns: ["org_id","row_id"]
isOneToOne: false
      referencedRelation: "import_rows"
      referencedColumns: ["org_id","id"]
    }
                  ]
                },"salary_records": {
                  Row: {
                    "approval_ref": string | null,"approved_by": string | null,"basic_enc": string | null,"created_at": string,"effective_from": string,"employee_id": string,"gross_enc": string,"id": string,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_ref"?: string | null,"approved_by"?: string | null,"basic_enc"?: string | null,"created_at"?: string,"effective_from": string,"employee_id": string,"gross_enc": string,"id"?: string,"org_id": string
                  }
                  Update: {
                    "approval_ref"?: string | null,"approved_by"?: string | null,"basic_enc"?: string | null,"created_at"?: string,"effective_from"?: string,"employee_id"?: string,"gross_enc"?: string,"id"?: string,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "salary_records_org_id_approved_by_fkey"
      columns: ["org_id","approved_by"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "salary_records_org_id_employee_id_fkey"
      columns: ["org_id","employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["org_id","id"]
    },{
      foreignKeyName: "salary_records_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "v_report_attendance": {
                  Row: {
                    "date": string,"department": string | null,"employee_id": string,"status": Database["public"]['Enums']["attendance_status"]
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_report_employees": {
                  Row: {
                    "date_of_exit": string | null,"date_of_joining": string | null,"department": string | null,"designation": string | null,"id": string,"location": string | null,"manager_id": string | null,"status": Database["public"]['Enums']["employee_status"]
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_report_leave": {
                  Row: {
                    "created_at": string,"days": number,"decided_at": string | null,"department": string | null,"employee_id": string,"end_date": string,"leave_type_code": string,"start_date": string,"status": Database["public"]['Enums']["leave_status"]
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "append_access":
{ Args: { "p_action": Database["public"]['Enums']["access_action"],"p_actor_id": string,"p_field_name": string,"p_org_id": string,"p_reason": string,"p_subject_employee_id": string }; Returns: number
                           },
"append_audit":
{ Args: { "p_action": string,"p_actor_id": string,"p_after": Json,"p_before": Json,"p_entity": string,"p_entity_id": string,"p_org_id": string }; Returns: number
                           },
"append_audit_self":
{ Args: { "p_action": string,"p_after": Json,"p_before": Json,"p_entity": string,"p_entity_id": string }; Returns: number
                           },
"apply_nudge_response":
{ Args: { "p_change": Json,"p_choice": string,"p_nudge": string,"p_value": string }; Returns: string
                           },
"audited_ciphertext":
{ Args: { "p_actor": string,"p_employee": string,"p_field": string,"p_org": string,"p_reason": string,"p_user": string }; Returns: Json
                           },
"auth_employee_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"auth_org_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"auth_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["app_role"]
                           },
"cancel_leave":
{ Args: { "p_request": string }; Returns: Database["public"]['Enums']["leave_status"]
                           },
"change_request_payload":
{ Args: { "p_id": string }; Returns: {
              "employee": string,"enc": string,"field": string,"hash": string,"last4": string,"plain": string,"status": Database["public"]['Enums']["change_status"]
            }[]
                           },
"create_change_request":
{ Args: { "p_employee": string,"p_enc": string,"p_field": string,"p_hash": string,"p_last4": string,"p_plain": string,"p_via": Database["public"]['Enums']["source_type"] }; Returns: string
                           },
"create_delegation":
{ Args: { "p_delegate": string,"p_end": string,"p_start": string }; Returns: string
                           },
"decide_change_request":
{ Args: { "p_decision": string,"p_id": string }; Returns: {
              "out_employee_id": string,"out_field_name": string
            }[]
                           },
"decide_leave":
{ Args: { "p_decision": string,"p_note": string,"p_request": string }; Returns: Database["public"]['Enums']["leave_status"]
                           },
"decide_leave_as":
{ Args: { "p_actor": string,"p_decision": string,"p_note": string,"p_request": string }; Returns: Database["public"]['Enums']["leave_status"]
                           },
"employee_active":
{ Args: { "p_employee": string,"p_org": string }; Returns: boolean
                           },
"employee_freshness_inputs":
{ Args: { "p_ids": (string)[] }; Returns: {
              "employee_id": string,"field_name": string,"full_name": string,"status": Database["public"]['Enums']["employee_status"],"verified_at": string
            }[]
                           },
"employee_private_details":
{ Args: { "target": string }; Returns: {
              "address": string,"date_of_birth": string,"emergency_contact_name": string,"emergency_contact_phone": string,"gender": string
            }[]
                           },
"escalate_leave":
{ Args: { "p_assigned_before": string,"p_expected_level": number,"p_new_approver": string,"p_request": string }; Returns: boolean
                           },
"first_broken_log":
{ Args: { "p_org": string,"p_table": string }; Returns: number
                           },
"freshness_inputs":
{ Args: { "p_ids": (string)[],"p_org": string }; Returns: {
              "employee_id": string,"field_name": string,"full_name": string,"status": Database["public"]['Enums']["employee_status"],"verified_at": string
            }[]
                           },
"has_role":
{ Args: { "roles": (Database["public"]['Enums']["app_role"])[] }; Returns: boolean
                           },
"health_ping":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"hr_update_employee":
{ Args: { "p_changes": Json,"p_employee": string }; Returns: undefined
                           },
"ingest_apply":
{ Args: { "p": Json }; Returns: string
                           },
"ingest_candidates":
{ Args: { "p_bank_hashes": (string)[],"p_codes": (string)[],"p_dobs": (string)[],"p_emails": (string)[],"p_pan_hashes": (string)[],"p_phones": (string)[] }; Returns: {
              "bank_account_hash": string,"date_of_birth": string,"email": string,"employee_code": string,"full_name": string,"id": string,"pan_hash": string,"phone": string
            }[]
                           },
"ingest_candidates_for":
{ Args: { "p_bank_hashes": (string)[],"p_codes": (string)[],"p_dobs": (string)[],"p_emails": (string)[],"p_pan_hashes": (string)[],"p_phones": (string)[],"p_user": string }; Returns: {
              "bank_account_hash": string,"date_of_birth": string,"email": string,"employee_code": string,"full_name": string,"id": string,"pan_hash": string,"phone": string
            }[]
                           },
"ingest_employee_ids_by_email":
{ Args: { "p_emails": (string)[] }; Returns: {
              "email": string,"id": string
            }[]
                           },
"ingest_employee_snapshot":
{ Args: { "p_employee": string }; Returns: Json
                           },
"ingest_employee_snapshot_for":
{ Args: { "p_employee": string,"p_user": string }; Returns: Json
                           },
"ingest_operator":
{ Args: { "p_user": string }; Returns: {
              "created_at": string,
"disabled": boolean,
"employee_id": string | null,
"id": string,
"org_id": string,
"preferred_channel": Database["public"]['Enums']["notify_channel"],
"role": Database["public"]['Enums']["app_role"]
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"ingest_row_payload":
{ Args: { "p_rows": (string)[] }; Returns: {
              "batch_id": string,"cluster_key": string,"file_id": string,"id": string,"normalized": Json,"row_number": number,"status": Database["public"]['Enums']["row_status"]
            }[]
                           },
"ingest_row_payload_for":
{ Args: { "p_rows": (string)[],"p_user": string }; Returns: {
              "batch_id": string,"cluster_key": string,"file_id": string,"id": string,"normalized": Json,"row_number": number,"status": Database["public"]['Enums']["row_status"]
            }[]
                           },
"ingest_write":
{ Args: { "p_id": string,"p_mode": string,"p_table": string,"p_values": Json }; Returns: undefined
                           },
"is_manager_of":
{ Args: { "target": string }; Returns: boolean
                           },
"ist_today":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"leave_apply_decision":
{ Args: { "p_actor": string,"p_event": string,"p_note": string,"p_request": string,"p_rule": string }; Returns: Database["public"]['Enums']["leave_status"]
                           },
"leave_context":
{ Args: { "p_employee": string,"p_end": string,"p_start": string,"p_type": string }; Returns: Json
                           },
"leave_hr_fallback":
{ Args: { "p_exclude": string,"p_org": string }; Returns: string
                           },
"leave_route":
{ Args: { "p_date": string,"p_employee": string }; Returns: {
              "approver": string,"via": string
            }[]
                           },
"leave_rule_matches":
{ Args: { "ctx": Json,"rule": Json }; Returns: boolean
                           },
"leave_timeline":
{ Args: { "p_request": string }; Returns: {
              "action": string,"actor_name": string,"approver_name": string,"at": string,"detail": Json
            }[]
                           },
"leave_working_dates":
{ Args: { "p_end": string,"p_org": string,"p_start": string }; Returns: string[]
                           },
"log_denied_access":
{ Args: { "p_field": string,"p_reason": string,"p_subject": string,"p_user": string }; Returns: number
                           },
"masked_identifiers":
{ Args: { "target": string }; Returns: {
              "aadhaar_last4": string,"bank_account_last4": string,"pan_last4": string
            }[]
                           },
"my_pending_approvals":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"days": number,"employee_id": string,"employee_name": string,"end_date": string,"escalation_level": number,"id": string,"leave_type": string,"reason": string,"start_date": string,"status": Database["public"]['Enums']["leave_status"]
            }[]
                           },
"offboard_employee":
{ Args: { "p_anonymize_after": string,"p_employee": string,"p_exit": string,"p_payroll_until": string }; Returns: undefined
                           },
"offboarding_anonymize":
{ Args: { "p_employee": string,"p_today": string }; Returns: boolean
                           },
"offboarding_reroute_approvals":
{ Args: { "p_employee": string }; Returns: string[]
                           },
"offboarding_revoke_access":
{ Args: { "p_employee": string,"p_today": string }; Returns: boolean
                           },
"override_payroll_flag":
{ Args: { "p_flag": string,"p_reason": string }; Returns: undefined
                           },
"payroll_check_inputs":
{ Args: { "p_period": string }; Returns: {
              "bank_account_hash": string,"bank_verified_at": string,"date_of_exit": string,"date_of_joining": string,"department": string,"employee_code": string,"employee_id": string,"full_name": string,"has_bank": boolean,"has_ifsc": boolean,"has_pan": boolean,"status": Database["public"]['Enums']["employee_status"]
            }[]
                           },
"payroll_complete_check":
{ Args: { "p_check": string,"p_signature": string,"p_stats": Json,"p_user": string }; Returns: undefined
                           },
"payroll_export_rows":
{ Args: { "p_check": string,"p_format": string,"p_user": string }; Returns: {
              "bank_account_enc": string,"date_of_exit": string,"date_of_joining": string,"department": string,"employee_code": string,"employee_id": string,"full_name": string,"gross_enc": string,"ifsc": string,"pan_enc": string
            }[]
                           },
"payroll_operator":
{ Args: { "p_user": string }; Returns: {
              "created_at": string,
"disabled": boolean,
"employee_id": string | null,
"id": string,
"org_id": string,
"preferred_channel": Database["public"]['Enums']["notify_channel"],
"role": Database["public"]['Enums']["app_role"]
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"payroll_salary_history":
{ Args: { "p_period": string,"p_user": string }; Returns: {
              "approved_by": string,"effective_from": string,"employee_id": string,"gross_enc": string
            }[]
                           },
"policy_rule_valid":
{ Args: { "rule": Json }; Returns: boolean
                           },
"profile_details":
{ Args: { "target": string }; Returns: {
              "address": string,"date_of_birth": string,"email": string,"emergency_contact_name": string,"emergency_contact_phone": string,"gender": string,"phone": string
            }[]
                           },
"profile_masked":
{ Args: { "target": string }; Returns: {
              "aadhaar_last4": string,"bank_account_last4": string,"ifsc": string,"pan_last4": string
            }[]
                           },
"remind_leave":
{ Args: { "p_assigned_before": string,"p_request": string }; Returns: boolean
                           },
"report_fields":
{ Args: Record<PropertyKey, never>; Returns: {
              "field": string,"field_type": string,"view_name": string
            }[]
                           },
"report_sql":
{ Args: { "p": Json }; Returns: string
                           },
"require_access_log_reader":
{ Args: { "p_subject": string }; Returns: string
                           },
"require_ingest_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"require_payroll_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"run_report":
{ Args: { "p": Json }; Returns: {
              "bucket": string,"g1": string,"g2": string,"value": number
            }[]
                           },
"subject_access_log":
{ Args: { "p_before"?: number,"p_filter"?: string,"p_limit"?: number,"p_subject": string }; Returns: {
              "action": Database["public"]['Enums']["access_action"],"actor_name": string,"actor_role": Database["public"]['Enums']["app_role"],"created_at": string,"field_name": string,"id": number,"reason": string
            }[]
                           },
"subject_access_summary":
{ Args: { "p_since": string,"p_subject": string }; Returns: {
              "denied": number,"exports": number,"reveals": number,"views": number
            }[]
                           },
"submit_leave":
{ Args: { "p_end": string,"p_reason": string,"p_start": string,"p_type_code": string }; Returns: Json
                           },
"undo_merge":
{ Args: { "p_conflicts": Json,"p_merge": string }; Returns: string
                           },
"update_own_profile":
{ Args: { "changes": Json }; Returns: undefined
                           }
          }
          Enums: {
            "access_action": "view"|"reveal"|"export"|"denied","app_role": "employee"|"manager"|"hr"|"payroll"|"admin","attendance_status": "present"|"absent"|"half_day"|"leave"|"holiday"|"weekly_off","batch_status": "uploaded"|"mapping"|"processing"|"review"|"completed"|"failed","change_status": "pending"|"approved"|"rejected","confidence": "high"|"medium"|"low","employee_status": "active"|"exited","flag_severity": "critical"|"warning","leave_status": "submitted"|"auto_approved"|"pending"|"escalated"|"approved"|"rejected"|"cancelled","notify_channel": "email"|"whatsapp"|"sms"|"console","row_status": "pending"|"auto_linked"|"in_review"|"created"|"linked"|"discarded"|"error","source_type": "import_sheet"|"import_ocr"|"self_service"|"nudge"|"hr_edit"|"system"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "access_action": ["view", "reveal", "export", "denied"],"app_role": ["employee", "manager", "hr", "payroll", "admin"],"attendance_status": ["present", "absent", "half_day", "leave", "holiday", "weekly_off"],"batch_status": ["uploaded", "mapping", "processing", "review", "completed", "failed"],"change_status": ["pending", "approved", "rejected"],"confidence": ["high", "medium", "low"],"employee_status": ["active", "exited"],"flag_severity": ["critical", "warning"],"leave_status": ["submitted", "auto_approved", "pending", "escalated", "approved", "rejected", "cancelled"],"notify_channel": ["email", "whatsapp", "sms", "console"],"row_status": ["pending", "auto_linked", "in_review", "created", "linked", "discarded", "error"],"source_type": ["import_sheet", "import_ocr", "self_service", "nudge", "hr_edit", "system"]
          }
        }
} as const
