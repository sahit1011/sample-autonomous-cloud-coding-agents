# Graph Report - agentic-platform  (2026-12-09)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4328 nodes · 8743 edges · 225 communities (145 shown, 80 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 597 edges (avg confidence: 0.93)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d94cc2fe`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82
- Community 83
- Community 84
- Community 85
- Community 86
- Community 87
- Community 88
- Community 89
- Community 90
- Community 91
- Community 92
- Community 93
- Community 94
- Community 95
- Community 96
- Community 97
- Community 98
- Community 99
- Community 100
- Community 101
- Community 102
- Community 103
- Community 104
- Community 105
- Community 106
- Community 107
- Community 108
- Community 109
- Community 110
- Community 111
- Community 112
- Community 113
- Community 114
- Community 115
- Community 116
- Community 117
- Community 118
- Community 119
- Community 120
- Community 121
- Community 122
- Community 123
- Community 124
- Community 125
- Community 126
- Community 127
- Community 128
- Community 129
- Community 130
- Community 131
- Community 132
- Community 133
- Community 134
- Community 135
- Community 136
- Community 137
- Community 138
- Community 139
- Community 140
- Community 141
- Community 142
- Community 143
- Community 144
- Community 145
- Community 146
- Community 147
- Community 148
- Community 149
- Community 150
- Community 151
- Community 152
- Community 153
- Community 154
- Community 156
- Community 157
- Community 158
- Community 159
- Community 160
- Community 161
- Community 162
- Community 163
- Community 164
- Community 165
- Community 166
- Community 167
- Community 168
- Community 169
- Community 170
- Community 171
- Community 172
- Community 173
- Community 174
- Community 176
- Community 177
- Community 178
- Community 179
- Community 180
- Community 181
- Community 182
- Community 183
- Community 184
- Community 185
- Community 186
- Community 187
- Community 188
- Community 189
- Community 198

## God Nodes (most connected - your core abstractions)
1. `Message` - 111 edges
2. `AgenticRequest` - 72 edges
3. `TextContent` - 68 edges
4. `AgenticResponse` - 62 edges
5. `LLMResponse` - 58 edges
6. `VectorSearchRequest` - 50 edges
7. `VectorSearchResponse` - 47 edges
8. `GetSessionContextResponse` - 44 edges
9. `GetMemoriesRequest` - 43 edges
10. `ToolCall` - 43 edges

## Surprising Connections (you probably didn't know these)
- `TestLiteLLMRequestConverter` --uses--> `LiteLLMRequestConverter`  [INFERRED]
  tests/unit/core/converter/test_litellm_converters.py → src/agentic_platform/core/converter/litellm_converters.py
- `TestLiteLLMResponseConverter` --uses--> `LiteLLMResponseConverter`  [INFERRED]
  tests/unit/core/converter/test_litellm_converters.py → src/agentic_platform/core/converter/litellm_converters.py
- `fake_llm()` --uses--> `EmbedResponse`  [INFERRED]
  tests/integ/gateways/memory_gateway/test_memory_gateway_pg_scoping.py → src/agentic_platform/core/models/embedding_models.py
- `TestPGMemoryClient` --uses--> `EmbedResponse`  [INFERRED]
  tests/unit/service/memory_gateway/client/memory/test_pg_memory_client.py → src/agentic_platform/core/models/embedding_models.py
- `TestLiteLLMRequestConverter` --uses--> `LLMRequest`  [INFERRED]
  tests/unit/core/converter/test_litellm_converters.py → src/agentic_platform/core/models/llm_models.py

## Import Cycles
- None detected.

## Communities (225 total, 80 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.04
Nodes (16): LangGraphChat, BedrockGatewayClient, LiteLLMGatewayClient, LLMGatewayClient, get_auth_token(), LiteLLMRequestConverter, LiteLLMResponseConverter, ConverseResponseConverter (+8 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (78): aws_cloudwatch_log_group.eks_cluster_logs, aws_eks_access_entry.additional_admins, aws_eks_access_entry.bastion_hosts, aws_eks_access_entry.cluster_admin, aws_eks_access_policy_association.additional_admins_policy, aws_eks_access_policy_association.bastion_hosts_policy, aws_eks_access_policy_association.cluster_admin_policy, aws_eks_addon.adot (+70 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (74): aws_appautoscaling_policy.ecs_policy_cpu, aws_appautoscaling_policy.ecs_policy_memory, aws_appautoscaling_target.ecs_target, aws_cloudwatch_log_group.ecs_exec, aws_cloudwatch_log_group.litellm, aws_ecs_cluster_capacity_providers.main, aws_ecs_cluster.main, aws_ecs_service.litellm (+66 more)

### Community 3 - "Community 3"
Cohesion: 0.07
Nodes (75): data.aws_caller_identity.current, Terraform module: infrastructure/stacks/platform-agentcore, local.common_tags, local.name_prefix, local.suffix, module.bastion, module.cloudfront_spa, module.cognito (+67 more)

### Community 4 - "Community 4"
Cohesion: 0.05
Nodes (66): aws_iam_role_policy.runtime_role_policy, aws_iam_role.runtime_role, awscc_bedrockagentcore_runtime.agent_runtime, awscc_bedrockagentcore_runtime_endpoint.agent_runtime_endpoint, data.aws_caller_identity.current, data.aws_region.current, Terraform module: infrastructure/modules/agentcore, local.create_runtime (+58 more)

### Community 5 - "Community 5"
Cohesion: 0.07
Nodes (62): aws_eks_addon.ebs_csi_driver, aws_iam_policy.agent_secret_policy, aws_iam_policy.bedrock_retrieval_policy, aws_iam_policy.external_secrets_parameter_store_policy, aws_iam_policy.external_secrets_policy, aws_iam_policy.litellm_bedrock_policy, aws_iam_policy.litellm_postgres_policy, aws_iam_policy.litellm_redis_policy (+54 more)

### Community 6 - "Community 6"
Cohesion: 0.05
Nodes (65): data.aws_eks_cluster_auth.cluster, data.aws_eks_cluster.cluster, Terraform module: infrastructure/modules/k8s-configmap, kubernetes_config_map.config, output.config_map_name, output.created, output.namespace, provider.kubernetes (+57 more)

### Community 7 - "Community 7"
Cohesion: 0.07
Nodes (61): aws_backup_plan.postgres, aws_backup_selection.postgres, aws_backup_vault.postgres, aws_db_event_subscription.postgres_events, aws_db_parameter_group.postgres, aws_db_subnet_group.postgres, aws_iam_policy.rds_connect_policy, aws_iam_role.backup_role (+53 more)

### Community 8 - "Community 8"
Cohesion: 0.07
Nodes (15): mcp_response_to_agent_response(), tool_spec(), decorator(), wrapper(), AudioContent, BaseContent, ImageContent, JsonContent (+7 more)

### Community 9 - "Community 9"
Cohesion: 0.08
Nodes (8): main(), _write_error(), _write_output(), get_m2m_token(), get_secret_from_arn(), assert_response_structure(), create_mock_request(), WeatherParams

### Community 10 - "Community 10"
Cohesion: 0.05
Nodes (13): ChatController, ChatPrompt, chat(), AgenticRequest, AgenticRequestStream, Usage, TestEvaluatorOptimizerWorkflow, TestOrchestratorWorkflow (+5 more)

### Community 11 - "Community 11"
Cohesion: 0.07
Nodes (50): aws_kms_alias.main, aws_kms_key.main, data.aws_caller_identity.current, data.aws_region.current, Terraform module: infrastructure/modules/kms, output.kms_alias_arn, output.kms_alias_name, output.kms_key_arn (+42 more)

### Community 12 - "Community 12"
Cohesion: 0.09
Nodes (10): RetrieveRequest, RetrieveResponse, VectorSearchResponse, VectorSearchResult, RetrieveController, VectorSearchClient, retrieve(), TestRetrievalGateway (+2 more)

### Community 13 - "Community 13"
Cohesion: 0.07
Nodes (4): FilterCondition, VectorSearchRequest, BedrockKnowledgeBaseClient, TestBedrockKnowledgeBaseClient

### Community 14 - "Community 14"
Cohesion: 0.09
Nodes (12): StrandsStreamingConverter, BaseStreamEvent, ContentBlockEnd, ContentBlockStart, DoneEvent, ErrorEvent, StartEvent, StreamEventType (+4 more)

### Community 15 - "Community 15"
Cohesion: 0.08
Nodes (16): get_auth_context(), set_auth_context(), set_auth_token(), CognitoTokenAuthConverter, TokenAuthConverter, AgenticPlatformAuth, ServiceAuth, UserAuth (+8 more)

### Community 16 - "Community 16"
Cohesion: 0.11
Nodes (42): aws_cognito_identity_pool.main, aws_cognito_identity_pool_roles_attachment.main, aws_cognito_resource_server.api, aws_cognito_user_group.platform_admin, aws_cognito_user_group.platform_user, aws_cognito_user_group.super_admin, aws_cognito_user_pool_client.m2m_client, aws_cognito_user_pool_client.web_client (+34 more)

### Community 17 - "Community 17"
Cohesion: 0.09
Nodes (42): aws_elasticache_parameter_group.redis_cache, aws_elasticache_replication_group.redis_cache, aws_elasticache_subnet_group.redis_cache, aws_iam_policy.redis_cache_connect, aws_secretsmanager_secret.redis_cache_auth, aws_secretsmanager_secret_version.redis_cache_auth, aws_security_group.redis_cache, data.aws_caller_identity.current (+34 more)

### Community 18 - "Community 18"
Cohesion: 0.09
Nodes (10): CreateMemoryRequest, CreateMemoryResponse, MediaInfo, Memory, CreateMemoryController, MemoryClient, create_memory(), _request() (+2 more)

### Community 19 - "Community 19"
Cohesion: 0.04
Nodes (48): context, dockerfile, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, interval, retries, test (+40 more)

### Community 20 - "Community 20"
Cohesion: 0.11
Nodes (41): aws_cloudwatch_log_group.vpc_flow_log_group, aws_default_security_group.default, aws_eip.nat_1, aws_eip.nat_2, aws_flow_log.vpc_flow_log, aws_iam_role_policy.vpc_flow_log_policy, aws_iam_role.vpc_flow_log_role, aws_internet_gateway.main (+33 more)

### Community 21 - "Community 21"
Cohesion: 0.09
Nodes (13): get_config_from_ssm(), get_token(), AthenaQueryResult, generate_sql_query(), get_query_results(), list_query_executions(), run_athena_query(), get_table_details() (+5 more)

### Community 22 - "Community 22"
Cohesion: 0.10
Nodes (40): aws_bedrockagent_data_source.kb_s3, aws_bedrockagent_knowledge_base.kb, aws_iam_policy.kb_s3_access, aws_iam_policy.kb_vectors_access, aws_iam_role.kb_role, aws_iam_role_policy_attachment.kb_s3_access, aws_iam_role_policy_attachment.kb_vectors_access, aws_s3_bucket.kb_data (+32 more)

### Community 23 - "Community 23"
Cohesion: 0.11
Nodes (40): aws_iam_instance_profile.bastion_profile, aws_iam_policy.bedrock_bastion_policy, aws_iam_policy.ecr_bastion_policy, aws_iam_policy.eks_bastion_policy, aws_iam_policy.rds_cs_connect_policy, aws_iam_policy.redis_bastion_policy, aws_iam_policy.secrets_manager_bastion_policy, aws_iam_policy.ssm_parameter_bastion_policy (+32 more)

### Community 24 - "Community 24"
Cohesion: 0.09
Nodes (7): GetMemoriesRequest, GetMemoriesResponse, GetMemoriesController, get_memories(), TestMemoryScoping, TestMemoryGateway, TestGetMemoriesController

### Community 25 - "Community 25"
Cohesion: 0.05
Nodes (44): Statement, Version, AWSTemplateFormatVersion, Properties, Type, Description, Export, Value (+36 more)

### Community 26 - "Community 26"
Cohesion: 0.04
Nodes (44): additionalConfigMaps, agentSecret, arn, configKey, configDefaults, LLM_GATEWAY_ENDPOINT, MEMORY_GATEWAY_ENDPOINT, RETRIEVAL_GATEWAY_ENDPOINT (+36 more)

### Community 27 - "Community 27"
Cohesion: 0.04
Nodes (44): agentSecret, configKey, aws, account, region, configDefaults, LITELLM_API_ENDPOINT, MEMORY_GATEWAY_ENDPOINT (+36 more)

### Community 28 - "Community 28"
Cohesion: 0.05
Nodes (42): build-container.sh script, if, name, needs, permissions, runs-on, steps, strategy (+34 more)

### Community 29 - "Community 29"
Cohesion: 0.06
Nodes (7): run_migrations_offline(), run_migrations_online(), DatabaseConfig, EngineType, EnvironmentType, PostgresDB, provide_token()

### Community 30 - "Community 30"
Cohesion: 0.07
Nodes (11): find_callers(), find_importers(), trace_impact(), create_graph_store(), GraphStore, find_callers(), find_dependencies(), find_importers() (+3 more)

### Community 32 - "Community 32"
Cohesion: 0.08
Nodes (4): BaseLLMRequestConverter, ConverseRequestConverter, BaseLLMResponseConverter, ToolSpec

### Community 33 - "Community 33"
Cohesion: 0.11
Nodes (8): GetSessionContextRequest, GetSessionContextResponse, GetSessionContextController, get_session_context(), _raw_session_row(), _session(), TestSessionContextScoping, TestGetSessionContextController

### Community 34 - "Community 34"
Cohesion: 0.05
Nodes (40): additionalConfigMaps, agentSecret, configKey, configDefaults, env, name, value, fullnameOverride (+32 more)

### Community 35 - "Community 35"
Cohesion: 0.08
Nodes (4): ExtractRegexFormatter, PGMemoryClient, CreateMemoryPrompt, TestPGMemoryClient

### Community 36 - "Community 36"
Cohesion: 0.10
Nodes (8): UpsertSessionContextRequest, UpsertSessionContextResponse, get_caller_user_id(), UpsertSessionContextController, health(), upsert_session_context(), _request(), TestUpsertSessionContextController

### Community 37 - "Community 37"
Cohesion: 0.05
Nodes (39): Statement, Version, AWSTemplateFormatVersion, Description, Properties, Type, Description, Export (+31 more)

### Community 38 - "Community 38"
Cohesion: 0.05
Nodes (39): agentSecret, arn, configKey, aws, account, region, configDefaults, LLM_GATEWAY_ENDPOINT (+31 more)

### Community 39 - "Community 39"
Cohesion: 0.05
Nodes (38): agentSecret, configKey, aws, account, region, configDefaults, LITELLM_API_ENDPOINT, MEMORY_GATEWAY_ENDPOINT (+30 more)

### Community 40 - "Community 40"
Cohesion: 0.08
Nodes (4): invoke(), AgenticResponse, TestDIYAgentController, TestPyAIAgentController

### Community 41 - "Community 41"
Cohesion: 0.11
Nodes (6): LangChainMessageConverter, PydanticAIMessageConverter, PydanticAIStreamingEventConverter, ToolCall, ToolResult, ToolResultEvent

### Community 42 - "Community 42"
Cohesion: 0.06
Nodes (35): agentSecret, configKey, configDefaults, LITELLM_API_ENDPOINT, MEMORY_GATEWAY_ENDPOINT, RETRIEVAL_GATEWAY_ENDPOINT, env, name (+27 more)

### Community 43 - "Community 43"
Cohesion: 0.06
Nodes (35): agentSecret, configKey, configDefaults, LITELLM_API_ENDPOINT, MEMORY_GATEWAY_ENDPOINT, RETRIEVAL_GATEWAY_ENDPOINT, env, name (+27 more)

### Community 44 - "Community 44"
Cohesion: 0.06
Nodes (35): agentSecret, configKey, aws, account, region, configDefaults, MEMORY_PROVIDER, env (+27 more)

### Community 45 - "Community 45"
Cohesion: 0.13
Nodes (7): invoke(), stream(), chat(), stream_chat(), handle_exceptions(), decorator(), configuration_server_middleware()

### Community 46 - "Community 46"
Cohesion: 0.13
Nodes (32): aws_secretsmanager_secret_version.litellm_secret_update, data.aws_secretsmanager_secret.litellm_secret, data.aws_secretsmanager_secret_version.litellm_secret, Terraform module: infrastructure/modules/postgres-admin-setup, local.existing_secret, local.litellm_user_password, output.config, output.litellm_connection_string (+24 more)

### Community 47 - "Community 47"
Cohesion: 0.06
Nodes (34): agentSecret, configKey, aws, account, region, env, name, value (+26 more)

### Community 48 - "Community 48"
Cohesion: 0.11
Nodes (17): get_branches(), branch_report_to_dict(), BranchReport, extract_branches(), _get_parser(), GraphNode, parse_directory(), parse_file() (+9 more)

### Community 49 - "Community 49"
Cohesion: 0.09
Nodes (5): AgenticChatPrompt, AgenticRagPrompt, search_knowledge_base(), BasePrompt, RAGPrompt

### Community 50 - "Community 50"
Cohesion: 0.09
Nodes (3): configure_facade(), get_facade(), BaseObservabilityProvider

### Community 51 - "Community 51"
Cohesion: 0.12
Nodes (27): aws_s3_bucket_lifecycle_configuration.this, aws_s3_bucket_policy.this, aws_s3_bucket_public_access_block.this, aws_s3_bucket_server_side_encryption_configuration.this, aws_s3_bucket.this, aws_s3_bucket_versioning.this, data.aws_iam_policy_document.cloudfront_oac, Terraform module: infrastructure/modules/s3 (+19 more)

### Community 52 - "Community 52"
Cohesion: 0.12
Nodes (24): aws_cloudfront_distribution.spa_website, aws_cloudfront_origin_access_control.spa_website, aws_cloudfront_response_headers_policy.spa_website, aws_cloudfront_vpc_origin.alb, data.aws_cloudfront_cache_policy.managed_caching_disabled, data.aws_cloudfront_cache_policy.managed_caching_optimized, data.aws_cloudfront_origin_request_policy.managed_all_viewer, data.aws_cloudfront_origin_request_policy.managed_cors_s3_origin (+16 more)

### Community 53 - "Community 53"
Cohesion: 0.13
Nodes (26): aws_secretsmanager_secret.agent_secret, aws_secretsmanager_secret.litellm_secret, aws_secretsmanager_secret_version.agent_secret, aws_secretsmanager_secret_version.litellm_secret, data.aws_caller_identity.current, data.aws_region.current, Terraform module: infrastructure/modules/litellm, output.agent_secret_arn (+18 more)

### Community 55 - "Community 55"
Cohesion: 0.07
Nodes (14): event_loop(), mock_auth_service(), mock_auth_user(), mock_aws_components(), mock_bedrock_client(), mock_database_dependencies(), mock_memory_client(), mock_retrieval_client() (+6 more)

### Community 56 - "Community 56"
Cohesion: 0.11
Nodes (21): Terraform module: infrastructure/modules/kubernetes, helm_release.aws_load_balancer_controller, helm_release.external_secrets, helm_release.otel_collectors, kubernetes_config_map.platform_config, kubernetes_namespace.observability, kubernetes_storage_class_v1.gp3, output.config_map_name (+13 more)

### Community 57 - "Community 57"
Cohesion: 0.09
Nodes (3): SessionContext, TestRequestModels, TestSessionContextModel

### Community 58 - "Community 58"
Cohesion: 0.07
Nodes (27): fullnameOverride, image, pullPolicy, repository, tag, ingress, enabled, path (+19 more)

### Community 59 - "Community 59"
Cohesion: 0.11
Nodes (9): event_loop(), IntegrationTestClient, llm_gateway_client(), memory_gateway_client(), retrieval_gateway_client(), sample_agent_request(), sample_converse_request(), sample_create_memory_request() (+1 more)

### Community 60 - "Community 60"
Cohesion: 0.09
Nodes (26): module.redis, output.redis_auth_secret_arn, output.redis_cluster_arn, output.redis_cluster_id, output.redis_connect_policy_arn, output.redis_port, output.redis_primary_endpoint, output.redis_reader_endpoint (+18 more)

### Community 62 - "Community 62"
Cohesion: 0.21
Nodes (20): Branch, BranchArm, _extract_java(), current_scope(), in_target(), walk(), collect_if(), _extract_python() (+12 more)

### Community 65 - "Community 65"
Cohesion: 0.10
Nodes (25): Properties, Properties, Type, DependsOn, Properties, Type, Properties, Type (+17 more)

### Community 66 - "Community 66"
Cohesion: 0.10
Nodes (25): Properties, Properties, Type, DependsOn, Properties, Type, Properties, Type (+17 more)

### Community 67 - "Community 67"
Cohesion: 0.16
Nodes (23): module.cognito, module.irsa, output.cognito_auth_url, output.cognito_authenticated_role_arn, output.cognito_identity_pool_id, output.cognito_m2m_client_id, output.cognito_m2m_credentials_secret_arn, output.cognito_m2m_credentials_secret_name (+15 more)

### Community 69 - "Community 69"
Cohesion: 0.13
Nodes (6): ChromaDBRetrievalClient, get_chroma_os_docs_collection(), RetrievalResult, ChromaDBRetrievalClient, get_chroma_os_docs_collection(), RetrievalResult

### Community 71 - "Community 71"
Cohesion: 0.11
Nodes (21): ServerSideEncryptionConfiguration, DestinationBucketName, LogFilePrefix, Rules, BucketEncryption, BucketName, LoggingConfiguration, OwnershipControls (+13 more)

### Community 72 - "Community 72"
Cohesion: 0.10
Nodes (21): Type, Type, Properties, Type, Properties, Type, Properties, Type (+13 more)

### Community 73 - "Community 73"
Cohesion: 0.10
Nodes (21): Properties, Type, DependsOn, Properties, Type, DependsOn, Properties, Type (+13 more)

### Community 74 - "Community 74"
Cohesion: 0.11
Nodes (21): ServerSideEncryptionConfiguration, DestinationBucketName, LogFilePrefix, Rules, BucketEncryption, BucketName, LoggingConfiguration, OwnershipControls (+13 more)

### Community 75 - "Community 75"
Cohesion: 0.10
Nodes (21): Type, Type, Properties, Type, Properties, Type, Properties, Type (+13 more)

### Community 76 - "Community 76"
Cohesion: 0.10
Nodes (21): Properties, Type, DependsOn, Properties, Type, DependsOn, Properties, Type (+13 more)

### Community 77 - "Community 77"
Cohesion: 0.13
Nodes (6): CodeGraphMCPServer, find_dependencies(), graph_stats(), rebuild(), run_query(), get_graph_stats()

### Community 78 - "Community 78"
Cohesion: 0.15
Nodes (8): _cache_path(), invalidate_cache(), is_cache_valid(), load_cache(), _newest_source_mtime(), _repo_hash(), save_cache(), GraphEdge

### Community 80 - "Community 80"
Cohesion: 0.11
Nodes (19): Type, Properties, Type, Version, Condition, Properties, Type, Artifacts (+11 more)

### Community 81 - "Community 81"
Cohesion: 0.11
Nodes (19): Version, rules_to_suppress, cfn_nag, AssumeRolePolicyDocument, PolicyName, RoleName, TerraformStateLogsBucket, VPCFlowLogPolicy (+11 more)

### Community 82 - "Community 82"
Cohesion: 0.11
Nodes (19): Type, Properties, Type, Version, Condition, Properties, Type, Artifacts (+11 more)

### Community 83 - "Community 83"
Cohesion: 0.11
Nodes (19): Version, rules_to_suppress, cfn_nag, AssumeRolePolicyDocument, PolicyName, RoleName, TerraformStateLogsBucket, VPCFlowLogPolicy (+11 more)

### Community 85 - "Community 85"
Cohesion: 0.15
Nodes (19): local.name_prefix, module.bastion, module.kubernetes, module.litellm, module.parameter_store, output.bastion_instance_id, output.bastion_private_ip, output.litellm_postgres_iam_username (+11 more)

### Community 86 - "Community 86"
Cohesion: 0.14
Nodes (6): attacker_id(), cleanup(), fake_llm(), pg_provider(), victim_id(), victim_session()

### Community 88 - "Community 88"
Cohesion: 0.17
Nodes (17): Properties, Properties, Properties, Type, AvailabilityZone, CidrBlock, EnableDnsHostnames, EnableDnsSupport (+9 more)

### Community 89 - "Community 89"
Cohesion: 0.17
Nodes (17): Properties, Properties, Properties, Type, AvailabilityZone, CidrBlock, EnableDnsHostnames, EnableDnsSupport (+9 more)

### Community 90 - "Community 90"
Cohesion: 0.16
Nodes (7): agent_request_to_mcp(), create_mcp_error_response(), create_mcp_success_response(), MCPRequest, MCPResponse, validate_mcp_request(), validate_mcp_response()

### Community 91 - "Community 91"
Cohesion: 0.36
Nodes (15): add_helm_repo(), check_prerequisites(), command_exists(), create_namespace(), create_secrets(), deploy_langfuse(), generate_hex_key(), generate_password() (+7 more)

### Community 95 - "Community 95"
Cohesion: 0.16
Nodes (4): diy_agent_with_tools(), mock_llm_gateway_client(), mock_memory_client(), mock_tool_spec()

### Community 96 - "Community 96"
Cohesion: 0.19
Nodes (15): Statement, Statement, Statement, Version, Bucket, PolicyDocument, TerraformStateBucketPolicy, Action (+7 more)

### Community 97 - "Community 97"
Cohesion: 0.19
Nodes (15): Statement, Statement, Statement, Version, Bucket, PolicyDocument, TerraformStateBucketPolicy, Action (+7 more)

### Community 98 - "Community 98"
Cohesion: 0.13
Nodes (6): mock_converter(), mock_llm_gateway_client(), mock_memory_client(), mock_pydantic_ai_components(), mock_tool_function(), pyai_agent_with_mocks()

### Community 99 - "Community 99"
Cohesion: 0.14
Nodes (14): DeliverLogsPermissionArn, KmsKeyId, LogDestinationType, LogGroupName, ResourceId, ResourceType, RetentionInDays, TrafficType (+6 more)

### Community 100 - "Community 100"
Cohesion: 0.14
Nodes (14): DeliverLogsPermissionArn, KmsKeyId, LogDestinationType, LogGroupName, ResourceId, ResourceType, RetentionInDays, TrafficType (+6 more)

### Community 101 - "Community 101"
Cohesion: 0.19
Nodes (14): secretKeyRef, langfuse, encryptionKey, nextauth, resources, salt, service, secret (+6 more)

### Community 102 - "Community 102"
Cohesion: 0.18
Nodes (3): WeatherToolServer, get_alerts(), get_forecast()

### Community 103 - "Community 103"
Cohesion: 0.15
Nodes (14): local.common_tags, module.cloudfront_spa, module.s3_spa_website, output.cloudfront_distribution_arn, output.cloudfront_distribution_id, output.cloudfront_domain_name, output.s3_spa_website_bucket_arn, output.s3_spa_website_bucket_name (+6 more)

### Community 104 - "Community 104"
Cohesion: 0.14
Nodes (14): module.eks, output.eks_cluster_arn, output.eks_cluster_endpoint, output.eks_cluster_iam_role_arn, output.eks_cluster_id, output.eks_cluster_name, output.eks_cluster_oidc_issuer_url, output.eks_cluster_security_group_id (+6 more)

### Community 105 - "Community 105"
Cohesion: 0.14
Nodes (14): module.postgres_aurora, output.postgres_cluster_arn, output.postgres_cluster_endpoint, output.postgres_cluster_id, output.postgres_cluster_port, output.postgres_cluster_reader_endpoint, output.postgres_database_name, output.postgres_master_user_secret_arn (+6 more)

### Community 106 - "Community 106"
Cohesion: 0.17
Nodes (3): StrandsAgenticChatAgent, create_stream(), event_generator()

### Community 107 - "Community 107"
Cohesion: 0.15
Nodes (12): general_settings, master_key, ui, api_key, model, model_list, litellm_params, model_name (+4 more)

### Community 108 - "Community 108"
Cohesion: 0.21
Nodes (12): clickhouse, keeper, resources, resources, cpu, memory, cpu, memory (+4 more)

### Community 109 - "Community 109"
Cohesion: 0.24
Nodes (4): audit_remaining(), main(), migrate_cell(), migrate_notebook()

### Community 111 - "Community 111"
Cohesion: 0.18
Nodes (11): Description, Type, Parameters, CICDRoleName, PlatformAdminRoleName, RepoUrl, Description, Type (+3 more)

### Community 112 - "Community 112"
Cohesion: 0.18
Nodes (11): ComputeType, Default, Description, EnvironmentVariables, Image, PrivilegedMode, Type, Name (+3 more)

### Community 113 - "Community 113"
Cohesion: 0.18
Nodes (11): Default, Description, Type, Description, Type, Description, Type, Parameters (+3 more)

### Community 114 - "Community 114"
Cohesion: 0.18
Nodes (11): Description, Type, Description, Type, Parameters, CICDRoleName, FederatedRoleName, RepoBranchName (+3 more)

### Community 115 - "Community 115"
Cohesion: 0.18
Nodes (11): ComputeType, Default, Description, EnvironmentVariables, Image, PrivilegedMode, Type, Name (+3 more)

### Community 117 - "Community 117"
Cohesion: 0.25
Nodes (5): Calculator, handle_calculation(), Operation, weather_report(), WeatherReportInput

### Community 119 - "Community 119"
Cohesion: 0.20
Nodes (10): rules_to_suppress, Metadata, Properties, Type, cfn_nag, Version, PolicyDocument, ECRPushPolicy (+2 more)

### Community 120 - "Community 120"
Cohesion: 0.20
Nodes (8): ENVIRONMENT, PG_CONNECTION_URL, PG_DATABASE, PG_PASSWORD, PG_READ_ONLY_PASSWORD, PG_READ_ONLY_USER, PG_USER, run-migrations.sh script

### Community 121 - "Community 121"
Cohesion: 0.29
Nodes (9): data.aws_caller_identity.current, data.aws_eks_cluster_auth.main, Terraform module: infrastructure/stacks/platform-eks, local.suffix, null_resource.wait_for_access_entries, provider.aws, provider.helm, provider.kubernetes (+1 more)

### Community 122 - "Community 122"
Cohesion: 0.22
Nodes (9): features, experimentalFeaturesEnabled, signUpDisabled, telemetryEnabled, postgresql, primary, resources, redis (+1 more)

### Community 123 - "Community 123"
Cohesion: 0.20
Nodes (10): alb.ingress.kubernetes.io/group.name, alb.ingress.kubernetes.io/healthcheck-interval-seconds, alb.ingress.kubernetes.io/healthcheck-path, alb.ingress.kubernetes.io/healthcheck-protocol, alb.ingress.kubernetes.io/healthcheck-timeout-seconds, alb.ingress.kubernetes.io/listen-ports, alb.ingress.kubernetes.io/scheme, alb.ingress.kubernetes.io/success-codes (+2 more)

### Community 124 - "Community 124"
Cohesion: 0.20
Nodes (10): host, paths, className, enabled, hosts, tls, ingress, path (+2 more)

### Community 126 - "Community 126"
Cohesion: 0.22
Nodes (9): Name, PublicSubnet1Id, VPCCidrBlock, Description, Export, Value, Description, Export (+1 more)

### Community 127 - "Community 127"
Cohesion: 0.22
Nodes (9): Name, PublicSubnet1Id, VPCCidrBlock, Description, Export, Value, Description, Export (+1 more)

### Community 128 - "Community 128"
Cohesion: 0.22
Nodes (8): apiVersion, appVersion, description, maintainers, name, name, type, version

### Community 129 - "Community 129"
Cohesion: 0.22
Nodes (8): apiVersion, appVersion, description, maintainers, name, name, type, version

### Community 130 - "Community 130"
Cohesion: 0.22
Nodes (8): apiVersion, appVersion, description, maintainers, name, name, type, version

### Community 131 - "Community 131"
Cohesion: 0.22
Nodes (8): apiVersion, appVersion, description, maintainers, name, name, type, version

### Community 132 - "Community 132"
Cohesion: 0.31
Nodes (3): create_admin_user(), generate_random_string(), get_config_from_ssm()

### Community 136 - "Community 136"
Cohesion: 0.25
Nodes (7): clusterName, namespace, region, serviceAccount, create, name, roleArn

### Community 137 - "Community 137"
Cohesion: 0.25
Nodes (8): existingSecret, existingSecretKey, existingSecretPasswordKey, rootPasswordSecretKey, rootUserSecretKey, auth, auth, auth

### Community 139 - "Community 139"
Cohesion: 0.25
Nodes (3): create_stream(), invoke(), event_generator()

### Community 141 - "Community 141"
Cohesion: 0.32
Nodes (3): Calculator, handle_calculation(), Operation

### Community 142 - "Community 142"
Cohesion: 0.29
Nodes (6): Conditions, UseKMSEncryption, Outputs, PrivateSubnet2Id, Description, Value

### Community 143 - "Community 143"
Cohesion: 0.33
Nodes (7): Statement, Statement, Action, Condition, Effect, Principal, Resource

### Community 144 - "Community 144"
Cohesion: 0.29
Nodes (7): Version, Properties, Type, AssumeRolePolicyDocument, ManagedPolicyArns, Resources, GitHubActionsRole

### Community 145 - "Community 145"
Cohesion: 0.29
Nodes (7): Description, Value, Description, Value, Outputs, GitHubActionsRoleArn, GitHubActionsRoleName

### Community 146 - "Community 146"
Cohesion: 0.29
Nodes (6): Conditions, UseKMSEncryption, Outputs, PrivateSubnet2Id, Description, Value

### Community 147 - "Community 147"
Cohesion: 0.29
Nodes (7): database, secretKeys, username, auth, adminPasswordKey, replicationPasswordKey, userPasswordKey

### Community 149 - "Community 149"
Cohesion: 0.33
Nodes (6): Condition, Properties, Type, AliasName, TargetKeyId, ProjectKMSKeyAlias

### Community 150 - "Community 150"
Cohesion: 0.33
Nodes (6): Properties, Type, ClientIdList, ThumbprintList, Url, GitHubOIDCProvider

### Community 151 - "Community 151"
Cohesion: 0.33
Nodes (6): Condition, Properties, Type, AliasName, TargetKeyId, ProjectKMSKeyAlias

### Community 157 - "Community 157"
Cohesion: 0.40
Nodes (5): UseKMS, AllowedValues, Default, Description, Type

### Community 158 - "Community 158"
Cohesion: 0.40
Nodes (4): AWSTemplateFormatVersion, Conditions, HasRepositoryPrefix, Description

### Community 159 - "Community 159"
Cohesion: 0.40
Nodes (5): UseKMS, AllowedValues, Default, Description, Type

### Community 160 - "Community 160"
Cohesion: 0.60
Nodes (5): persistence, enabled, size, persistence, persistence

### Community 163 - "Community 163"
Cohesion: 0.50
Nodes (4): PrivateSubnet1Id, Description, Export, Value

### Community 164 - "Community 164"
Cohesion: 0.50
Nodes (4): PublicSubnet2Id, Description, Export, Value

### Community 165 - "Community 165"
Cohesion: 0.50
Nodes (4): VPCId, Description, Export, Value

### Community 166 - "Community 166"
Cohesion: 0.50
Nodes (4): RepoBranchName, Default, Description, Type

### Community 167 - "Community 167"
Cohesion: 0.50
Nodes (4): StackName, Default, Description, Type

### Community 168 - "Community 168"
Cohesion: 0.50
Nodes (4): TerraformPath, Default, Description, Type

### Community 169 - "Community 169"
Cohesion: 0.50
Nodes (4): PrivateSubnet1Id, Description, Export, Value

### Community 170 - "Community 170"
Cohesion: 0.50
Nodes (4): PublicSubnet2Id, Description, Export, Value

### Community 171 - "Community 171"
Cohesion: 0.50
Nodes (4): VPCId, Description, Export, Value

### Community 172 - "Community 172"
Cohesion: 0.50
Nodes (4): RepoUrl, Default, Description, Type

### Community 173 - "Community 173"
Cohesion: 0.50
Nodes (4): StackName, Default, Description, Type

### Community 174 - "Community 174"
Cohesion: 0.50
Nodes (4): TerraformPath, Default, Description, Type

## Knowledge Gaps
- **10 isolated node(s):** `ENVIRONMENT`, `PG_CONNECTION_URL`, `PG_DATABASE`, `PG_PASSWORD`, `PG_READ_ONLY_PASSWORD` (+5 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 1604 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **80 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Message` connect `Community 8` to `Community 0`, `Community 133`, `Community 9`, `Community 10`, `Community 12`, `Community 14`, `Community 18`, `Community 24`, `Community 32`, `Community 33`, `Community 35`, `Community 40`, `Community 41`, `Community 49`, `Community 55`, `Community 57`, `Community 84`, `Community 90`, `Community 94`, `Community 110`, `Community 118`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Are the 35 inferred relationships involving `Message` (e.g. with `StrandsJiraAgent` and `ChatController`) actually correct?**
  _`Message` has 35 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ENVIRONMENT`, `PG_CONNECTION_URL`, `PG_DATABASE` to the rest of the system?**
  _10 weakly-connected nodes found - possible missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.041119360365505425 - nodes in this community are weakly interconnected._
- **Why does `Terraform module: infrastructure/modules/parameter-store` connect `Community 6` to `Community 3`, `Community 85`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Are the 37 inferred relationships involving `AgenticRequest` (e.g. with `create_stream()` and `invoke()`) actually correct?**
  _`AgenticRequest` has 37 INFERRED edges - model-reasoned connections that need verification._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05541368743615935 - nodes in this community are weakly interconnected._