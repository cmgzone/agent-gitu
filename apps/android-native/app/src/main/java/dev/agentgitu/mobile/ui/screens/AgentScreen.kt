package dev.agentgitu.mobile.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import dev.agentgitu.mobile.ui.viewmodel.MainTab
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

private sealed interface CodingChatItem {
    val key: String

    data class UserBubble(
        override val key: String,
        val text: String,
        val time: String,
    ) : CodingChatItem

    data class AgentBubble(
        override val key: String,
        val text: String,
        val time: String,
        val filesChanged: List<String> = emptyList(),
        val verification: List<String> = emptyList(),
        val blockers: List<String> = emptyList(),
        val files: List<RunFile> = emptyList(),
        val badge: String? = null,
    ) : CodingChatItem

    data class SystemPill(
        override val key: String,
        val text: String,
    ) : CodingChatItem
}

/**
 * Coding Chat modeled directly after Cowork Chat:
 * Full-bleed scrolling conversational stream with FLOATING official AI character,
 * FLOATING frosted workspace pill & circular action buttons, collapsible reasoning
 * & tool activity pills, inline approval/plan/question gates, and FLOATING bottom composer.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AgentScreen(
    state: AppUiState,
    vm: GituAppViewModel,
) {
    val s = LocalStitchPalette.current
    val clipboard = LocalClipboardManager.current
    val voiceState by vm.voiceState.collectAsStateWithLifecycle()
    var sidebarOpen by remember { mutableStateOf(false) }
    var sidebarSearch by remember { mutableStateOf("") }
    var sidebarAllSessions by remember { mutableStateOf(true) }
    var homeProjectFilter by remember { mutableStateOf("") }
    var codingMode by remember { mutableStateOf("agent") } // "agent" | "chat"
    var effort by remember { mutableStateOf("high") }
    var composer by remember { mutableStateOf("") }
    var showReasoning by remember { mutableStateOf(false) }
    var showActivity by remember { mutableStateOf(false) }
    var showCheckpoints by remember { mutableStateOf(false) }
    var showCreateProjectDialog by remember { mutableStateOf(false) }
    var showTagFolderDialog by remember { mutableStateOf(false) }
    var showRunFoldersDialog by remember { mutableStateOf(false) }
    var projectToDelete by remember { mutableStateOf<Project?>(null) }
    var runToDelete by remember { mutableStateOf<Run?>(null) }
    var showModelPicker by remember { mutableStateOf(false) }
    var fullViewBubbleText by remember { mutableStateOf<Pair<String, String>?>(null) }

    val projectRuns = remember(state.runs, state.selectedProjectPath) {
        state.runs.filter { vm.isRunForProject(it, state.selectedProjectPath) }
    }
    val activeRun = state.activeRun?.takeIf { state.selectedRunId != null }
    val selectedProject = state.projects.firstOrNull { it.path == state.selectedProjectPath }
    val codingTeammate = remember(state.teammates) {
        state.teammates.firstOrNull {
            it.name.equals("Forge", ignoreCase = true) ||
                it.tagline.contains("cod", ignoreCase = true) ||
                it.tagline.contains("eng", ignoreCase = true)
        }
    }
    val coderName = codingTeammate?.name ?: "Forge"
    val coderShape = codingTeammate?.avatar?.shape ?: "dot-hexa"
    val coderColor = codingTeammate?.avatar?.color ?: "#3fd68f"
    val coderImageUrl = codingTeammate?.avatar?.imageUrl

    val reasoningText = remember(activeRun?.runId, state.activeRunEvents) {
        if (activeRun == null) "" else GituAppViewModel.extractReasoningText(state.activeRunEvents)
    }

    // Separate conversational bubbles from step/tool activity so Coding chat reads cleanly like Cowork
    val parsedStream = remember(activeRun, state.activeRunEvents) {
        buildCodingStream(activeRun, if (activeRun == null) emptyList() else state.activeRunEvents)
    }

    val listState = rememberLazyListState()
    LaunchedEffect(activeRun?.runId, parsedStream.chatItems.size, parsedStream.activityEvents.size) {
        if (activeRun != null) {
            val lastIdx = listState.layoutInfo.totalItemsCount - 1
            if (lastIdx >= 0 && parsedStream.chatItems.isNotEmpty()) {
                listState.animateScrollToItem(lastIdx)
            }
        }
    }

    val pullState = rememberPullToRefreshState()
    val hasActiveOrAttentionSession = remember(state.runs) {
        state.runs.any { it.isRunning || it.needsInput }
    }
    val openSession: (Run) -> Unit = { run ->
        val runProj = run.projectPath?.trim().orEmpty()
        if (runProj.isNotBlank() && runProj != state.selectedProjectPath) {
            vm.selectProject(runProj)
        }
        vm.openRun(run.runId)
        sidebarOpen = false
    }
    val startNewTask: () -> Unit = {
        val text = composer.trim()
        if (text.isNotEmpty() && !state.startingRun) {
            vm.startRun(
                goal = text,
                mode = codingMode,
                provider = state.modelsCatalog.effectiveProvider,
                model = state.modelsCatalog.effectiveModel,
                effort = effort,
            )
            composer = ""
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface),
    ) {
        // 1. FULL-BLEED SCROLLABLE CODING CHAT STREAM WITH PULL-TO-REFRESH
        PullToRefreshBox(
            isRefreshing = state.isRefreshing,
            onRefresh = { vm.pullRefreshCoding() },
            state = pullState,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = pullState,
                    isRefreshing = state.isRefreshing,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 122.dp),
                )
            },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    top = if (activeRun == null) 78.dp else 130.dp,
                    bottom = if (activeRun == null) 32.dp else 108.dp,
                    start = if (activeRun == null) 16.dp else 12.dp,
                    end = if (activeRun == null) 16.dp else 12.dp,
                ),
                verticalArrangement = Arrangement.spacedBy(if (activeRun == null) 16.dp else 10.dp),
            ) {
                if (state.offlineMode) {
                    item(key = "offline_banner") {
                        StitchBanner("Offline — showing cached coding session.", isError = true)
                    }
                }

                if (activeRun == null) {
                    // ── CODING HOME: Centered Hero + Prompt Box, Projects Down Below ──
                    item(key = "home_hero_prompt") {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 12.dp)
                                .animateItem(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            StitchCharacterAvatar(
                                label = coderName,
                                accentHex = coderColor,
                                shapeName = coderShape,
                                imageUrl = coderImageUrl,
                                size = 54.dp,
                                floating = true,
                                working = false,
                                statusDotColor = s.success,
                            )
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = "What shall we build?",
                                    style = MaterialTheme.typography.headlineSmall,
                                    color = s.onSurface,
                                )
                                Text(
                                    text = "Describe your coding task or pick a project below.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurfaceVariant,
                                )
                            }

                            // Active project & permissions bar directly above the centered prompt box
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = s.surfaceContainerLowest,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    modifier = Modifier
                                        .weight(1f, fill = false)
                                        .clickable { showCreateProjectDialog = true },
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Folder,
                                            contentDescription = null,
                                            tint = s.primary,
                                            modifier = Modifier.size(14.dp),
                                        )
                                        Text(
                                            text = selectedProject?.name ?: "Default workspace",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = s.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                Spacer(Modifier.width(8.dp))
                                CodingFloatingPill(
                                    label = if (state.codingPermissions.access == "auto") "Full access" else "Ask first",
                                    selected = state.codingPermissions.access == "auto",
                                    onClick = {
                                        vm.updateCodingPermissions(if (state.codingPermissions.access == "auto") "ask" else "auto")
                                    },
                                )
                            }

                            // Centered Elevated Prompt Box Card
                            AnimatedVisibility(visible = voiceState.active && voiceState.minimized) {
                                InlineVoiceActiveRibbon(
                                    voiceState = voiceState,
                                    onExpand = { vm.setVoiceMinimized(false) },
                                    onToggleMute = { vm.toggleVoiceMute() },
                                    onEndCall = { vm.endVoiceCall() },
                                )
                            }
                            if (voiceState.active && !voiceState.minimized) {
                                AnimatedInlineVoiceComposer(
                                    voiceState = voiceState,
                                    onToggleMute = { vm.toggleVoiceMute() },
                                    onToggleSpeaker = { vm.toggleVoiceSpeaker() },
                                    onSwitchToTyping = { vm.setVoiceMinimized(true) },
                                    onEndCall = { vm.endVoiceCall() },
                                    onRetry = { vm.retryVoiceCall() },
                                    onOpenByokSetup = { vm.openLiveKitByokSetup() },
                                )
                            } else {
                                Surface(
                                    shape = RoundedCornerShape(22.dp),
                                    color = s.surfaceContainerLowest,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    shadowElevation = 6.dp,
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 14.dp, vertical = 12.dp),
                                        verticalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .heightIn(min = 68.dp),
                                        ) {
                                            if (composer.isEmpty()) {
                                                Text(
                                                    text = "What would you like to build or fix?",
                                                    style = MaterialTheme.typography.bodyMedium,
                                                    color = s.onSurfaceVariant,
                                                )
                                            }
                                            BasicTextField(
                                                value = composer,
                                                onValueChange = { composer = it },
                                                textStyle = MaterialTheme.typography.bodyMedium.copy(color = s.onSurface),
                                                cursorBrush = SolidColor(s.primary),
                                                maxLines = 6,
                                                modifier = Modifier.fillMaxWidth(),
                                            )
                                        }

                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Row(
                                                modifier = Modifier
                                                    .weight(1f)
                                                    .horizontalScroll(rememberScrollState()),
                                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Surface(
                                                    shape = CircleShape,
                                                    color = s.surfaceContainerLow,
                                                    border = BorderStroke(1.dp, s.outlineVariant),
                                                    modifier = Modifier.clickable {
                                                        vm.refreshModels()
                                                        showModelPicker = true
                                                    },
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                    ) {
                                                        Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(12.dp))
                                                        Text(
                                                            text = state.modelsCatalog.effectiveModel?.substringAfterLast('/')?.take(16) ?: "Model",
                                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                                            color = s.onSurface,
                                                            maxLines = 1,
                                                        )
                                                    }
                                                }
                                                CodingFloatingPill(
                                                    label = if (codingMode == "agent") "Agent" else "Chat",
                                                    selected = codingMode == "agent",
                                                    onClick = { codingMode = if (codingMode == "agent") "chat" else "agent" },
                                                )
                                                CodingFloatingPill(
                                                    label = effort.replaceFirstChar { it.uppercase() },
                                                    selected = false,
                                                    onClick = {
                                                        effort = when (effort) {
                                                            "low" -> "medium"
                                                            "medium" -> "high"
                                                            else -> "low"
                                                        }
                                                    },
                                                )
                                                Surface(
                                                    shape = CircleShape,
                                                    color = s.surfaceContainerLow,
                                                    border = BorderStroke(1.dp, s.outlineVariant),
                                                    modifier = Modifier.clickable { showTagFolderDialog = true },
                                                ) {
                                                    Icon(
                                                        Icons.Default.CreateNewFolder,
                                                        contentDescription = "Tag folder",
                                                        tint = s.onSurfaceVariant,
                                                        modifier = Modifier
                                                            .padding(6.dp)
                                                            .size(14.dp),
                                                    )
                                                }
                                            }
                                            StitchCircleIconButton(
                                                icon = Icons.Default.GraphicEq,
                                                contentDescription = "Voice session",
                                                outlined = true,
                                                size = 34.dp,
                                                onClick = { vm.startCodingVoiceCall() },
                                            )
                                            StitchCircleIconButton(
                                                icon = Icons.Default.ArrowUpward,
                                                contentDescription = "Start coding task",
                                                primary = composer.isNotBlank() && !state.startingRun,
                                                outlined = composer.isBlank() || state.startingRun,
                                                size = 36.dp,
                                                onClick = startNewTask,
                                            )
                                        }
                                    }
                                }
                            }

                            // Clean quick-starter prompt chips beneath the centered prompt box
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                listOf(
                                    "Fix a failing test" to "Find the failing test in this project, fix the cause, and verify it passes.",
                                    "Explain this codebase" to "Give me a concise tour of this project: main entry points, architecture, and where to start.",
                                    "Add a small feature" to "Add a small, useful feature to this project, implement it cleanly, and verify it works.",
                                    "Review changes" to "Review uncommitted changes in this project for bugs, missing tests, and risks.",
                                ).forEach { (label, promptText) ->
                                    Surface(
                                        shape = CircleShape,
                                        color = s.surfaceContainerLow,
                                        border = BorderStroke(1.dp, s.outlineVariant),
                                        modifier = Modifier.clickable { composer = promptText },
                                    ) {
                                        Text(
                                            text = label,
                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.5.sp),
                                            color = s.onSurfaceVariant,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // ── PROJECTS SECTION DOWN BELOW ──
                    item(key = "home_projects_header") {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            HorizontalDivider(color = s.outlineVariant)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.FolderOpen,
                                        contentDescription = null,
                                        tint = s.onSurfaceVariant,
                                        modifier = Modifier.size(17.dp),
                                    )
                                    Text(
                                        text = "Projects",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = s.onSurface,
                                    )
                                    Surface(
                                        shape = CircleShape,
                                        color = s.surfaceContainerLow,
                                        border = BorderStroke(1.dp, s.outlineVariant),
                                    ) {
                                        Text(
                                            text = "${state.projects.size}",
                                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                            color = s.onSurfaceVariant,
                                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                        )
                                    }
                                }
                                Surface(
                                    shape = CircleShape,
                                    color = s.primary,
                                    modifier = Modifier.clickable { showCreateProjectDialog = true },
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Icon(Icons.Default.Add, contentDescription = null, tint = s.onPrimary, modifier = Modifier.size(14.dp))
                                        Text("Add project", style = MaterialTheme.typography.labelSmall, color = s.onPrimary)
                                    }
                                }
                            }
                            if (state.projects.size > 3) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = s.surfaceContainerLow,
                                    border = BorderStroke(1.dp, s.outlineVariant),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        Icon(Icons.Default.Search, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(15.dp))
                                        Box(modifier = Modifier.weight(1f)) {
                                            if (homeProjectFilter.isEmpty()) {
                                                Text("Filter projects…", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                            }
                                            BasicTextField(
                                                value = homeProjectFilter,
                                                onValueChange = { homeProjectFilter = it },
                                                textStyle = MaterialTheme.typography.bodySmall.copy(color = s.onSurface),
                                                cursorBrush = SolidColor(s.primary),
                                                singleLine = true,
                                                modifier = Modifier.fillMaxWidth(),
                                            )
                                        }
                                        if (homeProjectFilter.isNotEmpty()) {
                                            Icon(
                                                Icons.Default.Close,
                                                contentDescription = "Clear filter",
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier
                                                    .size(15.dp)
                                                    .clickable { homeProjectFilter = "" },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    val filteredProjects = state.projects.filter { proj ->
                        val q = homeProjectFilter.trim()
                        q.isEmpty() || proj.name.contains(q, ignoreCase = true) || proj.path.contains(q, ignoreCase = true)
                    }
                    if (filteredProjects.isEmpty()) {
                        item(key = "home_projects_empty") {
                            StitchCard(
                                modifier = Modifier.fillMaxWidth(),
                                containerColor = s.surfaceContainerLow,
                            ) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(18.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Text(
                                        text = if (homeProjectFilter.isNotBlank()) "No matching projects" else "Add your first project",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = s.onSurface,
                                    )
                                    Text(
                                        text = if (homeProjectFilter.isNotBlank()) {
                                            "Try another filter or add a new project."
                                        } else {
                                            "Open an existing local folder or create a new project workspace."
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurfaceVariant,
                                    )
                                    StitchPrimaryButton(
                                        text = "Add local folder or project",
                                        onClick = { showCreateProjectDialog = true },
                                    )
                                }
                            }
                        }
                    } else {
                        items(filteredProjects, key = { "home_proj_${it.path}" }) { proj ->
                            val isCurrent = proj.path == state.selectedProjectPath
                            val runsForProj = state.runs.filter { vm.isRunForProject(it, proj.path) }
                            val latestRun = runsForProj.firstOrNull()
                            val runningCount = runsForProj.count { it.isRunning }
                            val attentionCount = runsForProj.count { it.needsInput }
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = if (isCurrent) s.primary.copy(alpha = 0.06f) else s.surfaceContainerLowest,
                                border = BorderStroke(1.dp, if (isCurrent) s.primary.copy(alpha = 0.55f) else s.outlineVariant),
                                shadowElevation = if (isCurrent) 3.dp else 1.dp,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .animateItem()
                                    .clickable { vm.selectProject(proj.path) },
                            ) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(13.dp),
                                    verticalArrangement = Arrangement.spacedBy(9.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(36.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(if (isCurrent) s.primary.copy(alpha = 0.14f) else s.surfaceContainerLow)
                                                .border(1.dp, if (isCurrent) s.primary.copy(alpha = 0.3f) else s.outlineVariant, RoundedCornerShape(10.dp)),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(
                                                imageVector = if (proj.external) Icons.Default.FolderOpen else Icons.Default.Folder,
                                                contentDescription = null,
                                                tint = if (isCurrent) s.primary else s.onSurfaceVariant,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        }
                                        Column(
                                            modifier = Modifier.weight(1f),
                                            verticalArrangement = Arrangement.spacedBy(2.dp),
                                        ) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            ) {
                                                Text(
                                                    text = proj.name,
                                                    style = MaterialTheme.typography.titleSmall,
                                                    color = s.onSurface,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f, fill = false),
                                                )
                                                if (isCurrent) {
                                                    StitchBadge(text = "Active", tone = BadgeTone.PRIMARY)
                                                }
                                                if (proj.external) {
                                                    StitchBadge(text = "Local", tone = BadgeTone.NEUTRAL)
                                                }
                                            }
                                            Text(
                                                text = proj.path,
                                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 10.5.sp),
                                                color = s.onSurfaceVariant,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        IconButton(
                                            onClick = { projectToDelete = proj },
                                            modifier = Modifier.size(28.dp),
                                        ) {
                                            Icon(
                                                Icons.Default.DeleteOutline,
                                                contentDescription = "Remove project",
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(16.dp),
                                            )
                                        }
                                    }

                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = if (runsForProj.isEmpty()) "No sessions yet" else "${runsForProj.size} ${if (runsForProj.size == 1) "session" else "sessions"}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = s.onSurfaceVariant,
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            if (runningCount > 0) {
                                                StitchBadge(text = "$runningCount running", tone = BadgeTone.PRIMARY)
                                            }
                                            if (attentionCount > 0) {
                                                StitchBadge(text = "$attentionCount needs you", tone = BadgeTone.WARNING)
                                            }
                                        }
                                    }

                                    if (latestRun != null) {
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = s.surfaceContainerLow,
                                            border = BorderStroke(1.dp, s.outlineVariant),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { openSession(latestRun) },
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(6.dp)
                                                        .clip(CircleShape)
                                                        .background(
                                                            when {
                                                                latestRun.needsInput -> s.warning
                                                                latestRun.isRunning -> s.primary
                                                                latestRun.status == "failed" -> s.error
                                                                else -> s.onSurfaceVariant.copy(alpha = 0.55f)
                                                            },
                                                        ),
                                                )
                                                Text(
                                                    text = latestRun.goal.ifBlank { "Untitled session" },
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = s.onSurface,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                Text(
                                                    text = if (latestRun.isRunning) "Running" else "Resume",
                                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                                                    color = if (latestRun.isRunning) s.primary else s.onSurfaceVariant,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else {
                    // Conversational bubbles (User goals/follow-ups & Agent replies/report)
                    items(parsedStream.chatItems, key = { it.key }) { item ->
                        when (item) {
                            is CodingChatItem.UserBubble -> {
                                var menuOpen by remember(item.key) { mutableStateOf(false) }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .animateItem(),
                                    horizontalAlignment = Alignment.End,
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    Column(
                                        modifier = Modifier
                                            .widthIn(min = 52.dp, max = 280.dp)
                                            .clip(RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 4.dp))
                                            .background(s.primary)
                                            .padding(horizontal = 12.dp, vertical = 8.dp),
                                        verticalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        RichChatMessageContent(
                                            rawText = item.text,
                                            baseColor = s.onPrimary,
                                            fillWidth = false,
                                        )
                                        if (item.time.isNotBlank()) {
                                            Text(
                                                text = item.time,
                                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 12.sp),
                                                color = s.onPrimary.copy(alpha = 0.72f),
                                                modifier = Modifier.align(Alignment.End),
                                            )
                                        }
                                    }
                                    // ... action menu BELOW user bubble
                                    Box {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .clickable { menuOpen = true }
                                                .padding(horizontal = 6.dp, vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.MoreHoriz,
                                                contentDescription = "Message actions",
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(16.dp),
                                            )
                                        }
                                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                            DropdownMenuItem(
                                                text = { Text("Copy") },
                                                leadingIcon = { Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    clipboard.setText(AnnotatedString(item.text))
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Quote in composer") },
                                                leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    val snippet = item.text.trim().take(120)
                                                    composer = if (composer.isBlank()) "> $snippet\n\n" else "$composer\n> $snippet\n"
                                                },
                                            )
                                        }
                                    }
                                }
                            }

                            is CodingChatItem.SystemPill -> {
                                val cleanSys = remember(item.text) { ChatMessageFilter.filterVisibleReply(item.text) }
                                if (cleanSys.isNotBlank()) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .animateItem(),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(12.dp))
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, RoundedCornerShape(12.dp))
                                                .padding(horizontal = 10.dp, vertical = 4.dp),
                                        ) {
                                            MarkdownTextContent(
                                                text = cleanSys.take(200),
                                                baseColor = s.onSurfaceVariant,
                                                fontSizeSp = 11.5f,
                                                lineHeightSp = 15f,
                                                onOpenRun = { runId -> vm.openRun(runId) },
                                            )
                                        }
                                    }
                                }
                            }

                            is CodingChatItem.AgentBubble -> {
                                var menuOpen by remember(item.key) { mutableStateOf(false) }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .animateItem(),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    ) {
                                        Text(coderName, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                        val badgeLabel = item.badge ?: activeRun.model?.substringAfterLast('/')?.take(14)
                                        if (!badgeLabel.isNullOrBlank()) {
                                            Text(
                                                text = "• $badgeLabel",
                                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                                color = if (item.badge == "Verified") s.success else s.onSurfaceVariant,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                        }
                                        Spacer(Modifier.weight(1f))
                                        activeRun.usage?.costUsd?.takeIf { item.badge == "Verified" }?.let { c ->
                                            Text("$${"%.2f".format(c)}", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
                                        }
                                        if (item.time.isNotBlank()) {
                                            Text(item.time, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant)
                                        }
                                    }

                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                            .background(s.surfaceContainerLowest)
                                            .border(1.dp, s.outlineVariant, RoundedCornerShape(topStart = 6.dp, topEnd = 18.dp, bottomStart = 18.dp, bottomEnd = 18.dp))
                                            .padding(horizontal = 13.dp, vertical = 10.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        RichChatMessageContent(
                                            rawText = item.text,
                                            baseColor = s.onSurface,
                                            onSendAction = { prompt ->
                                                if (activeRun.isRunning) {
                                                    vm.sendRunMessage(activeRun.runId, prompt)
                                                } else {
                                                    vm.startRun(
                                                        goal = prompt,
                                                        mode = codingMode,
                                                        provider = state.modelsCatalog.effectiveProvider,
                                                        model = state.modelsCatalog.effectiveModel,
                                                        effort = effort,
                                                    )
                                                }
                                            },
                                            onOpenRun = { runId -> vm.openRun(runId) },
                                        )

                                        if (item.filesChanged.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                Text(
                                                    text = "Changed files (${item.filesChanged.size})",
                                                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                                    color = s.onSurfaceVariant,
                                                )
                                                item.filesChanged.take(8).forEach { filePath ->
                                                    Row(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clip(RoundedCornerShape(10.dp))
                                                            .background(s.surfaceContainerLow)
                                                            .border(1.dp, s.outlineVariant, RoundedCornerShape(10.dp))
                                                            .clickable { vm.openFilesExplorer() }
                                                            .padding(horizontal = 8.dp, vertical = 6.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                    ) {
                                                        Icon(Icons.Default.Description, contentDescription = null, tint = s.primary, modifier = Modifier.size(13.dp))
                                                        Text(
                                                            text = filePath,
                                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp),
                                                            color = s.onSurface,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f),
                                                        )
                                                    }
                                                }
                                            }
                                        }

                                        if (item.verification.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                Text("Verification", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.onSurfaceVariant)
                                                item.verification.take(5).forEach { check ->
                                                    Row(
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                                    ) {
                                                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = s.success, modifier = Modifier.size(13.dp))
                                                        Text(check, style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp), color = s.onSurface)
                                                    }
                                                }
                                            }
                                        }

                                        if (item.blockers.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                Text("Blockers", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.error)
                                                item.blockers.forEach { blocker ->
                                                    Text("• $blocker", style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp), color = s.onErrorContainer)
                                                }
                                            }
                                        }

                                        if (item.files.isNotEmpty()) {
                                            item.files.forEach { rf ->
                                                Row(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(12.dp))
                                                        .background(s.surfaceContainerLow)
                                                        .border(1.dp, s.outlineVariant, RoundedCornerShape(12.dp))
                                                        .clickable { vm.openFilesExplorer() }
                                                        .padding(horizontal = 9.dp, vertical = 7.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                ) {
                                                    Box(
                                                        modifier = Modifier
                                                            .size(28.dp)
                                                            .clip(RoundedCornerShape(8.dp))
                                                            .background(s.primary),
                                                        contentAlignment = Alignment.Center,
                                                    ) {
                                                        Icon(Icons.Default.Description, contentDescription = null, tint = s.onPrimary, modifier = Modifier.size(15.dp))
                                                    }
                                                    Text(
                                                        text = rf.name,
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = s.onSurface,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                        modifier = Modifier.weight(1f),
                                                    )
                                                    Text("Files", style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = s.onSurfaceVariant)
                                                }
                                            }
                                        }
                                    }

                                    // ... action menu BELOW agent bubble
                                    Box {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .clickable { menuOpen = true }
                                                .padding(horizontal = 6.dp, vertical = 2.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Icon(
                                                imageVector = Icons.Default.MoreHoriz,
                                                contentDescription = "Message actions",
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(16.dp),
                                            )
                                        }
                                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                            DropdownMenuItem(
                                                text = { Text("Copy") },
                                                leadingIcon = { Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    clipboard.setText(AnnotatedString(item.text))
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Open full view") },
                                                leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    fullViewBubbleText = coderName to item.text
                                                },
                                            )
                                            DropdownMenuItem(
                                                text = { Text("Quote in composer") },
                                                leadingIcon = { Icon(Icons.Default.FormatQuote, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                                onClick = {
                                                    menuOpen = false
                                                    val snippet = item.text.trim().take(120)
                                                    composer = if (composer.isBlank()) "> $snippet\n\n" else "$composer\n> $snippet\n"
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Compact Expandable Reasoning & Tool Activity Pills (keeps chat clean like Cowork)
                    if (reasoningText.isNotBlank() || parsedStream.activityEvents.isNotEmpty()) {
                        item(key = "activity_pills") {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (reasoningText.isNotBlank()) {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, CircleShape)
                                                .stitchPressBounce(pressedScale = 0.94f) { showReasoning = !showReasoning }
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Icon(Icons.Default.Psychology, contentDescription = null, tint = s.primary, modifier = Modifier.size(14.dp))
                                            Text("Reasoned • ${reasoningText.length} chars", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            Icon(
                                                if (showReasoning) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                                contentDescription = null,
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    }

                                    if (parsedStream.activityEvents.isNotEmpty()) {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, CircleShape)
                                                .stitchPressBounce(pressedScale = 0.94f) { showActivity = !showActivity }
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Icon(Icons.Default.Terminal, contentDescription = null, tint = s.primary, modifier = Modifier.size(14.dp))
                                            Text("Steps • ${parsedStream.activityEvents.size}", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            Icon(
                                                if (showActivity) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                                contentDescription = null,
                                                tint = s.onSurfaceVariant,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    }

                                    if (state.activeCheckpoints.isNotEmpty() || activeRun.status == "completed") {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(s.surfaceContainerLow)
                                                .border(1.dp, s.outlineVariant, CircleShape)
                                                .stitchPressBounce(pressedScale = 0.94f) {
                                                    vm.loadCheckpoints(activeRun.runId)
                                                    showCheckpoints = true
                                                }
                                                .padding(horizontal = 12.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Icon(Icons.Default.History, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(14.dp))
                                            Text("Checkpoints (${state.activeCheckpoints.size})", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                        }
                                    }
                                }

                                if (showReasoning && reasoningText.isNotBlank()) {
                                    StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                        Text(
                                            text = reasoningText,
                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                            color = s.onSurfaceVariant,
                                            modifier = Modifier.padding(12.dp),
                                        )
                                    }
                                }

                                if (showActivity && parsedStream.activityEvents.isNotEmpty()) {
                                    StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                        Column(
                                            modifier = Modifier.padding(12.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            parsedStream.activityEvents.takeLast(40).forEach { ev ->
                                                Row(
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                    verticalAlignment = Alignment.Top,
                                                ) {
                                                    Text(
                                                        text = ev.t.ifBlank { "step" },
                                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                                        color = s.primary,
                                                        maxLines = 1,
                                                    )
                                                    Text(
                                                        text = ev.text.take(220),
                                                        style = MaterialTheme.typography.bodySmall,
                                                        color = s.onSurfaceVariant,
                                                        modifier = Modifier.weight(1f),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Inline Pending Approvals (swipe right = Allow, swipe left = Deny; disappears immediately once settled)
                    val openApprovals = activeRun.pendingApprovals.filter { it.id !in state.settledCodingGateIds }
                    if (openApprovals.isNotEmpty()) {
                        items(openApprovals, key = { "appr_${it.id}" }) { approval ->
                            val pres = remember(approval) {
                                cardActionPresentation(approval.tool, approval.why, approval.summary)
                            }
                            var showTechnical by remember(approval.id) { mutableStateOf(false) }
                            val rawTechnical = remember(approval) {
                                listOfNotNull(
                                    approval.tool.takeIf { it.isNotBlank() }?.let { "Tool: $it" },
                                    approval.summary.takeIf { it.isNotBlank() },
                                ).joinToString("\n")
                            }
                            SwipeableRequestCard(
                                acceptLabel = "Allow",
                                deleteLabel = "Deny",
                                onAccept = {
                                    vm.resolveApproval(approval.id, true)
                                    true
                                },
                                onDelete = {
                                    vm.resolveApproval(approval.id, false)
                                    true
                                },
                                modifier = Modifier.animateItem(),
                            ) {
                                StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = s.tertiary, modifier = Modifier.size(16.dp))
                                                Text("Approval", style = MaterialTheme.typography.labelMedium, color = s.tertiary)
                                            }
                                            StitchBadge(text = "Swipe to decide", tone = BadgeTone.WARNING)
                                        }
                                        Text(pres.title, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                        if (pres.detail.isNotBlank()) {
                                            Text(pres.detail, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                        }
                                        if (rawTechnical.isNotBlank()) {
                                            Row(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable { showTechnical = !showTechnical }
                                                    .padding(vertical = 2.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                            ) {
                                                Icon(
                                                    if (showTechnical) Icons.Default.ExpandLess else Icons.Default.ChevronRight,
                                                    contentDescription = null,
                                                    tint = s.onSurfaceVariant,
                                                    modifier = Modifier.size(15.dp),
                                                )
                                                Text("Technical details", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                            }
                                            if (showTechnical) {
                                                Text(
                                                    text = rawTechnical,
                                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp),
                                                    color = s.onSurfaceVariant,
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(10.dp))
                                                        .background(s.surfaceContainer)
                                                        .padding(10.dp),
                                                )
                                            }
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            StitchPrimaryButton(text = "Allow", onClick = { vm.resolveApproval(approval.id, true) }, modifier = Modifier.weight(1f))
                                            StitchSecondaryButton(text = "Deny", onClick = { vm.resolveApproval(approval.id, false) }, danger = true, modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Inline Pending Plan Review (swipe right = Approve, swipe left = Revise; disappears once settled)
                    activeRun.pendingPlanReview?.takeIf { it.id !in state.settledCodingGateIds }?.let { review ->
                        item(key = "plan_${review.id}") {
                            var note by remember { mutableStateOf("") }
                            SwipeableRequestCard(
                                acceptLabel = "Approve",
                                deleteLabel = "Revise",
                                onAccept = {
                                    vm.resolvePlanReview(review.id, true, note)
                                    true
                                },
                                onDelete = {
                                    vm.resolvePlanReview(review.id, false, note)
                                    true
                                },
                                modifier = Modifier.animateItem(),
                            ) {
                                StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text("Plan review", style = MaterialTheme.typography.titleMedium, color = s.onSurface)
                                            StitchBadge(text = "Needs plan review", tone = BadgeTone.WARNING)
                                        }
                                        review.criteria.forEach { Text("• $it", style = MaterialTheme.typography.bodySmall, color = s.onSurface) }
                                        review.steps.forEachIndexed { idx, step ->
                                            Text("${idx + 1}. ${step.description}", style = MaterialTheme.typography.bodySmall, color = s.onSurface)
                                        }
                                        StitchInputField(value = note, onValueChange = { note = it }, label = "Review note (optional)", placeholder = "Optional feedback")
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            StitchPrimaryButton(text = "Approve plan", onClick = { vm.resolvePlanReview(review.id, true, note) }, modifier = Modifier.weight(1f))
                                            StitchSecondaryButton(text = "Revise", onClick = { vm.resolvePlanReview(review.id, false, note) }, outlined = true, modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Inline Pending Clarification Questions (disappears once answered)
                    activeRun.pendingQuestions?.takeIf { it.id !in state.settledCodingGateIds }?.let { pq ->
                        item(key = "q_${pq.id}") {
                            var selectedOpt by remember(pq.id) { mutableStateOf("") }
                            var ans by remember(pq.id) { mutableStateOf("") }
                            val hasOptions = pq.questions.any { it.options.isNotEmpty() }
                            var customOpen by remember(pq.id) { mutableStateOf(!hasOptions) }
                            StitchCard(modifier = Modifier.fillMaxWidth().animateItem(), containerColor = s.surfaceContainerLow) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Icon(Icons.Default.HelpOutline, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                                            Text("Question", style = MaterialTheme.typography.labelMedium, color = s.primary)
                                        }
                                        StitchBadge(text = "Needs your answer", tone = BadgeTone.PRIMARY)
                                    }
                                    pq.questions.forEach { q ->
                                        val (cleanQ, _) = remember(q.question) { cardQuestionDetail(q.question) }
                                        Text(cleanQ.ifBlank { q.question }, style = MaterialTheme.typography.bodyMedium, color = s.onSurface)
                                        if (q.options.isNotEmpty()) {
                                            @OptIn(ExperimentalLayoutApi::class)
                                            FlowRow(
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                q.options.forEach { opt ->
                                                    val isSel = selectedOpt == opt
                                                    Surface(
                                                        shape = RoundedCornerShape(10.dp),
                                                        color = if (isSel) s.primary.copy(alpha = 0.14f) else s.surfaceContainerLowest,
                                                        border = BorderStroke(1.dp, if (isSel) s.primary else s.outlineVariant),
                                                        modifier = Modifier.stitchPressBounce(pressedScale = 0.95f) {
                                                            selectedOpt = if (isSel) "" else opt
                                                        },
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                        ) {
                                                            if (isSel) {
                                                                Icon(Icons.Default.Check, contentDescription = null, tint = s.primary, modifier = Modifier.size(14.dp))
                                                            }
                                                            Text(opt, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                                        }
                                                    }
                                                }
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = if (customOpen) s.primary.copy(alpha = 0.10f) else Color.Transparent,
                                                    border = BorderStroke(1.dp, if (customOpen) s.primary else s.outlineVariant),
                                                    modifier = Modifier.stitchPressBounce(pressedScale = 0.95f) { customOpen = !customOpen },
                                                ) {
                                                    Text(
                                                        text = "Custom answer",
                                                        style = MaterialTheme.typography.labelMedium,
                                                        color = if (customOpen) s.onSurface else s.onSurfaceVariant,
                                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    if (customOpen || !hasOptions) {
                                        StitchInputField(
                                            value = ans,
                                            onValueChange = { ans = it },
                                            label = if (hasOptions) "Custom answer" else "Your answer",
                                            placeholder = "Write your answer…",
                                            singleLine = false,
                                            maxLines = 4,
                                        )
                                    }
                                    val finalAnswer = buildString {
                                        if (selectedOpt.isNotBlank()) append(selectedOpt.trim())
                                        if (ans.isNotBlank()) {
                                            if (isNotEmpty()) append("\n")
                                            append(ans.trim())
                                        }
                                    }
                                    StitchPrimaryButton(
                                        text = "Send answer",
                                        onClick = { vm.submitAnswer(pq.id, finalAnswer) },
                                        enabled = finalAnswer.isNotBlank(),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }
                    }

                    // Inline Pending Connection Card (exact parity with Web ui-connections.ts -> POST /api/runs/:id/connection)
                    activeRun.pendingConnection?.let { pc ->
                        item(key = "conn_${pc.id}") {
                            val req = pc.requirement
                            val setup = req?.setup
                            val isReauth = req?.requestType == "reauth" || !req?.existingConnectionId.isNullOrBlank()
                            var label by remember(pc.id) { mutableStateOf(setup?.label ?: req?.label?.ifBlank { req.providerHint } ?: "Service Connection") }
                            var provider by remember(pc.id) { mutableStateOf(req?.providerHint.orEmpty()) }
                            var baseUrl by remember(pc.id) { mutableStateOf(setup?.baseUrl ?: req?.baseUrl.orEmpty()) }
                            var docsUrl by remember(pc.id) { mutableStateOf(setup?.documentationUrl ?: req?.documentationUrl.orEmpty()) }
                            var validationPath by remember(pc.id) { mutableStateOf(setup?.validationPath ?: req?.validationPath ?: "/") }
                            var token by remember(pc.id) { mutableStateOf("") }
                            var showKey by remember(pc.id) { mutableStateOf(false) }
                            var showSettings by remember(pc.id) { mutableStateOf(baseUrl.isBlank()) }

                            StitchCard(modifier = Modifier.fillMaxWidth().animateItem(), containerColor = s.surfaceContainerLow) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        AppServiceLogo(
                                            serviceSlug = provider.ifBlank { label },
                                            baseUrl = baseUrl,
                                            fallbackLabel = label,
                                            servicesCatalog = state.connectedApps.services,
                                            size = 36.dp,
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = if (isReauth) "Update access to $label" else "Connect $label to continue",
                                                style = MaterialTheme.typography.titleSmall,
                                                color = s.onSurface,
                                            )
                                            Text(
                                                text = "Secure connection for this task",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = s.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    val desc = req?.description?.takeIf { it.isNotBlank() } ?: req?.reason.orEmpty()
                                    if (desc.isNotBlank()) {
                                        Text(desc, style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                    }
                                    if (!req?.requiredFor.isNullOrBlank()) {
                                        Text("Needed for: ${req!!.requiredFor}", style = MaterialTheme.typography.labelSmall, color = s.primary)
                                    }
                                    StitchInputField(
                                        value = token,
                                        onValueChange = { token = it },
                                        label = "API key or access token",
                                        placeholder = "Paste your key here",
                                        mono = true,
                                        visualTransformation = if (showKey) androidx.compose.ui.text.input.VisualTransformation.None else androidx.compose.ui.text.input.PasswordVisualTransformation(),
                                        trailingIcon = {
                                            IconButton(onClick = { showKey = !showKey }) {
                                                Icon(
                                                    imageVector = if (showKey) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                                    contentDescription = if (showKey) "Hide key" else "Show key",
                                                    tint = s.onSurfaceVariant,
                                                )
                                            }
                                        },
                                    )
                                    Text(
                                        text = "Saved securely on this device. Never sent to the model or task history.",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                        color = s.onSurfaceVariant,
                                    )
                                    Row(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { showSettings = !showSettings }
                                            .padding(vertical = 2.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Icon(
                                            if (showSettings) Icons.Default.ExpandLess else Icons.Default.ChevronRight,
                                            contentDescription = null,
                                            tint = s.onSurfaceVariant,
                                            modifier = Modifier.size(16.dp),
                                        )
                                        Text("Review connection settings", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    }
                                    if (showSettings) {
                                        StitchInputField(value = label, onValueChange = { label = it }, label = "Connection name")
                                        StitchInputField(value = provider, onValueChange = { provider = it }, label = "Provider", mono = true)
                                        StitchInputField(value = baseUrl, onValueChange = { baseUrl = it }, label = "API address", placeholder = "https://api.example.com", mono = true)
                                        StitchInputField(value = docsUrl, onValueChange = { docsUrl = it }, label = "API documentation (optional)", mono = true)
                                        StitchInputField(value = validationPath, onValueChange = { validationPath = it }, label = "Connection test path", mono = true)
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        StitchPrimaryButton(
                                            text = if (isReauth) "Save key & continue" else "Connect & continue",
                                            enabled = token.isNotBlank() && (isReauth || baseUrl.startsWith("http")),
                                            onClick = {
                                                vm.submitRunConnection(
                                                    runId = activeRun.runId,
                                                    label = label,
                                                    provider = provider.ifBlank { "custom" },
                                                    baseUrl = baseUrl,
                                                    documentationUrl = docsUrl.takeIf { it.isNotBlank() },
                                                    validationPath = validationPath.ifBlank { "/" },
                                                    capabilities = req?.capabilities.orEmpty(),
                                                    token = token,
                                                    existingConnectionId = req?.existingConnectionId,
                                                )
                                                token = ""
                                            },
                                            modifier = Modifier.weight(1f),
                                        )
                                        StitchSecondaryButton(
                                            text = "Connections",
                                            outlined = true,
                                            onClick = { vm.openConnections() },
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Live Working Indicator (rich animated clay character + active tool/app scanner)
                    if (activeRun.isRunning) {
                        item(key = "working_row") {
                            val lastEv = parsedStream.activityEvents.lastOrNull()
                            val inferredProgress = remember(lastEv, activeRun.project, selectedProject?.name) {
                                val rawText = lastEv?.text?.trim().orEmpty()
                                val rawType = lastEv?.typed?.get("type")?.jsonPrimitive?.contentOrNull
                                    ?: lastEv?.t.orEmpty()
                                val toolName = when {
                                    rawType.contains("command", ignoreCase = true) || rawType.contains("shell", ignoreCase = true) -> "run_command"
                                    rawType.contains("test", ignoreCase = true) -> "run_command"
                                    rawType.contains("edit", ignoreCase = true) || rawType.contains("file_changed", ignoreCase = true) -> "apply_edit"
                                    rawType.contains("read", ignoreCase = true) -> "read_file"
                                    rawType.contains("browse", ignoreCase = true) || rawText.contains("http", ignoreCase = true) -> "browse"
                                    else -> "gitu_task"
                                }
                                TeamProgress(
                                    agentName = coderName,
                                    text = rawText.ifBlank { "Working in ${activeRun.project ?: selectedProject?.name ?: "workspace"}…" },
                                    detail = rawText.take(100),
                                    tool = toolName,
                                    phase = "working",
                                )
                            }
                            RichWorkingIndicator(
                                agentName = coderName,
                                accentHex = coderColor,
                                shapeName = coderShape,
                                imageUrl = coderImageUrl,
                                progress = inferredProgress,
                                onClick = { showActivity = true },
                            )
                        }
                    }

                    // Error banner if run failed
                    activeRun.error?.takeIf { it.isNotBlank() }?.let { err ->
                        item(key = "run_error") {
                            StitchBanner(text = err, isError = true)
                        }
                    }
                }
            }
        }

        // Full-view message reader dialog (from ... -> Open full view)
        fullViewBubbleText?.let { (author, body) ->
            AlertDialog(
                onDismissRequest = { fullViewBubbleText = null },
                containerColor = s.surfaceContainerLowest,
                title = { Text(author, color = s.onSurface) },
                text = {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                    ) {
                        RichChatMessageContent(rawText = body, baseColor = s.onSurface)
                    }
                },
                confirmButton = {
                    TextButton(
                        onClick = {
                            clipboard.setText(AnnotatedString(body))
                            fullViewBubbleText = null
                        },
                    ) { Text("Copy", color = s.primary) }
                },
                dismissButton = {
                    TextButton(onClick = { fullViewBubbleText = null }) { Text("Close", color = s.onSurfaceVariant) }
                },
            )
        }

        // 2. FLOATING TOP OVERLAY: Clean Home Header when idle, full Run Header when in a session
        if (activeRun == null) {
            Row(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colorStops = arrayOf(
                                0.0f to s.surface.copy(alpha = 0.96f),
                                0.78f to s.surface.copy(alpha = 0.82f),
                                1.0f to Color.Transparent,
                            ),
                        ),
                    )
                    .statusBarsPadding()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Box {
                    StitchCircleIconButton(
                        icon = Icons.Default.Menu,
                        contentDescription = "Sessions sidebar",
                        outlined = true,
                        size = 38.dp,
                        onClick = { sidebarOpen = true },
                    )
                    if (hasActiveOrAttentionSession) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .size(9.dp)
                                .clip(CircleShape)
                                .background(s.primary)
                                .border(1.5.dp, s.surface, CircleShape),
                        )
                    }
                }
                Surface(
                    shape = CircleShape,
                    color = s.surfaceContainerLowest.copy(alpha = 0.94f),
                    border = BorderStroke(1.dp, s.outlineVariant),
                    shadowElevation = 2.dp,
                    modifier = Modifier.clickable { sidebarOpen = true },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Default.History,
                            contentDescription = null,
                            tint = s.primary,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = "Sessions (${state.runs.size})",
                            style = MaterialTheme.typography.labelMedium,
                            color = s.onSurface,
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    StitchCircleIconButton(
                        icon = Icons.Default.FolderOpen,
                        contentDescription = "Files & diff",
                        outlined = true,
                        size = 38.dp,
                        onClick = { vm.openFilesExplorer() },
                    )
                    StitchCircleIconButton(
                        icon = Icons.Default.Language,
                        contentDescription = "Agent browser",
                        outlined = true,
                        size = 38.dp,
                        onClick = { vm.openServerBrowser() },
                    )
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colorStops = arrayOf(
                                0.0f to s.surface.copy(alpha = 0.94f),
                                0.72f to s.surface.copy(alpha = 0.72f),
                                1.0f to Color.Transparent,
                            ),
                        ),
                    )
                    .statusBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(modifier = Modifier.fillMaxWidth()) {
                    // Floating Sidebar Menu Button (left)
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(top = 4.dp)
                            .shadow(6.dp, CircleShape),
                    ) {
                        StitchCircleIconButton(
                            icon = Icons.Default.Menu,
                            contentDescription = "Sessions sidebar",
                            outlined = true,
                            size = 36.dp,
                            onClick = { sidebarOpen = true },
                        )
                    }

                    // Floating Official Coding Character + Compact Frosted Project/Status Pill (center)
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                        modifier = Modifier.align(Alignment.TopCenter),
                    ) {
                        StitchCharacterAvatar(
                            label = coderName,
                            accentHex = coderColor,
                            shapeName = coderShape,
                            imageUrl = coderImageUrl,
                            size = 44.dp,
                            floating = true,
                            working = activeRun.isRunning,
                            statusDotColor = if (activeRun.isRunning) s.primary else s.success,
                        )

                        Surface(
                            shape = CircleShape,
                            color = s.surfaceContainerLowest.copy(alpha = 0.90f),
                            border = BorderStroke(1.dp, s.outlineVariant),
                            shadowElevation = 3.dp,
                            modifier = Modifier.clickable { sidebarOpen = true },
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(if (activeRun.isRunning) s.primary else s.success),
                                )
                                Text(
                                    text = selectedProject?.name ?: activeRun.project ?: coderName,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = s.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                val subtitle = if (activeRun.isRunning) {
                                    "• working"
                                } else {
                                    state.gitStatus?.branch?.ifBlank { activeRun.branch } ?: activeRun.branch
                                }
                                if (!subtitle.isNullOrBlank()) {
                                    Text(
                                        text = if (subtitle.startsWith("•")) subtitle else "• $subtitle",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                                        color = s.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }

                    // Floating Action Buttons (right: Stop, Files/Diff, Voice, Browser)
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (activeRun.isRunning) {
                            Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                                StitchCircleIconButton(
                                    icon = Icons.Default.Stop,
                                    contentDescription = "Stop run",
                                    danger = true,
                                    size = 36.dp,
                                    onClick = { vm.stopRun(activeRun.runId) },
                                )
                            }
                        }
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = Icons.Default.FolderOpen,
                                contentDescription = "Files & diff",
                                outlined = true,
                                size = 36.dp,
                                onClick = { vm.openFilesExplorer() },
                            )
                        }
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = Icons.Default.Call,
                                contentDescription = "Voice call",
                                primary = true,
                                size = 36.dp,
                                onClick = { vm.startCodingVoiceCall() },
                            )
                        }
                        Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                            StitchCircleIconButton(
                                icon = Icons.Default.Language,
                                contentDescription = "Agent browser",
                                outlined = true,
                                size = 36.dp,
                                onClick = { vm.openServerBrowser() },
                            )
                        }
                    }
                }

                // Floating Mode & Quick Context Pills
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CodingFloatingPill(
                        label = "Home",
                        selected = false,
                        onClick = { vm.closeRun() },
                    )
                    CodingFloatingPill(
                        label = "Agent",
                        selected = codingMode == "agent",
                        onClick = { codingMode = "agent" },
                    )
                    CodingFloatingPill(
                        label = "Chat",
                        selected = codingMode == "chat",
                        onClick = { codingMode = "chat" },
                    )
                    CodingFloatingPill(
                        label = if (state.codingPermissions.access == "auto") "Access: Auto" else "Access: Ask",
                        selected = state.codingPermissions.access == "auto",
                        onClick = {
                            vm.updateCodingPermissions(if (state.codingPermissions.access == "auto") "ask" else "auto")
                        },
                    )
                    state.gitStatus?.takeIf { it.isRepo }?.let { git ->
                        val changes = git.changed.size + git.modified.size + git.untracked.size
                        CodingFloatingPill(
                            label = if (git.clean) "git clean" else "$changes changed",
                            selected = false,
                            onClick = { vm.openFilesExplorer() },
                        )
                    }
                    CodingFloatingPill(
                        label = "Folders (${activeRun.taggedFolders.size})",
                        selected = activeRun.taggedFolders.isNotEmpty(),
                        onClick = { showRunFoldersDialog = true },
                    )
                }
            }
        }

        // 3. FLOATING BOTTOM COMPOSER OVERLAY (shown only during an active session; Home centers the prompt box)
        if (activeRun != null) {
            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colorStops = arrayOf(
                                0.0f to Color.Transparent,
                                0.35f to s.surface.copy(alpha = 0.85f),
                                1.0f to s.surface.copy(alpha = 0.98f),
                            ),
                        ),
                    )
                    .imePadding()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // 1-tap AI Model Switcher Pill
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.clickable {
                            vm.refreshModels()
                            showModelPicker = true
                        },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.AutoAwesome, contentDescription = null, tint = s.primary, modifier = Modifier.size(12.dp))
                            Text(
                                text = state.modelsCatalog.effectiveModel?.substringAfterLast('/')?.take(18) ?: "Model",
                                style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                                color = s.onSurface,
                            )
                            Icon(Icons.Default.ExpandMore, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(12.dp))
                        }
                    }
                    // Effort toggle pill
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.clickable {
                            effort = when (effort) {
                                "low" -> "medium"
                                "medium" -> "high"
                                else -> "low"
                            }
                        },
                    ) {
                        Text(
                            text = effort.replaceFirstChar { it.uppercase() },
                            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
                            color = s.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                        )
                    }
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.clickable { showTagFolderDialog = true },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.CreateNewFolder, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(13.dp))
                            Text("Tag folder", style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp), color = s.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.clickable {
                            if (voiceState.active && voiceState.minimized) {
                                vm.setVoiceMinimized(false)
                            } else {
                                vm.startCodingVoiceCall()
                            }
                        },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.GraphicEq, contentDescription = null, tint = s.onSurface, modifier = Modifier.size(13.dp))
                            Text("LiveKit", style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp), color = s.onSurface)
                        }
                    }
                    Surface(
                        shape = CircleShape,
                        color = s.surfaceContainerLowest.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, s.outlineVariant),
                        shadowElevation = 2.dp,
                        modifier = Modifier.clickable { sidebarOpen = true },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(Icons.Default.History, contentDescription = null, tint = s.onSurface, modifier = Modifier.size(13.dp))
                            Text("Sessions (${state.runs.size})", style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp), color = s.onSurface)
                        }
                    }
                }

                AnimatedVisibility(visible = voiceState.active && voiceState.minimized) {
                    InlineVoiceActiveRibbon(
                        voiceState = voiceState,
                        onExpand = { vm.setVoiceMinimized(false) },
                        onToggleMute = { vm.toggleVoiceMute() },
                        onEndCall = { vm.endVoiceCall() },
                    )
                }

                AnimatedContent(
                    targetState = voiceState.active && !voiceState.minimized,
                    transitionSpec = {
                        (fadeIn(tween(240)) + expandVertically(
                            animationSpec = spring(dampingRatio = 0.84f, stiffness = Spring.StiffnessMediumLow),
                            expandFrom = Alignment.Bottom,
                        )) togetherWith (fadeOut(tween(180)) + shrinkVertically(
                            animationSpec = spring(stiffness = Spring.StiffnessMedium),
                            shrinkTowards = Alignment.Bottom,
                        ))
                    },
                    label = "codingVoiceComposerMorph",
                ) { voiceInlineActive ->
                    if (voiceInlineActive) {
                        AnimatedInlineVoiceComposer(
                            voiceState = voiceState,
                            onToggleMute = { vm.toggleVoiceMute() },
                            onToggleSpeaker = { vm.toggleVoiceSpeaker() },
                            onSwitchToTyping = { vm.setVoiceMinimized(true) },
                            onEndCall = { vm.endVoiceCall() },
                            onRetry = { vm.retryVoiceCall() },
                            onOpenByokSetup = { vm.openLiveKitByokSetup() },
                        )
                    } else {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = s.surfaceContainerLowest.copy(alpha = 0.95f),
                                border = BorderStroke(1.dp, s.outlineVariant),
                                shadowElevation = 6.dp,
                                modifier = Modifier.weight(1f),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 14.dp, vertical = 9.dp),
                                ) {
                                    if (composer.isEmpty()) {
                                        Text(
                                            text = if (activeRun.isRunning) "Steer run or follow up…" else "Follow up on this session…",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = s.onSurfaceVariant,
                                        )
                                    }
                                    BasicTextField(
                                        value = composer,
                                        onValueChange = { composer = it },
                                        textStyle = MaterialTheme.typography.bodySmall.copy(color = s.onSurface),
                                        cursorBrush = SolidColor(s.primary),
                                        maxLines = 4,
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                            // Dynamic Send ↔ Stop button: Stop while working & empty, Send as soon as user starts typing!
                            val showStop = activeRun.isRunning && composer.isBlank()
                            Box(modifier = Modifier.shadow(6.dp, CircleShape)) {
                                StitchCircleIconButton(
                                    icon = if (showStop) Icons.Default.Stop else Icons.Default.ArrowUpward,
                                    contentDescription = if (showStop) "Stop run" else "Send",
                                    primary = !showStop && composer.isNotBlank() && !state.startingRun,
                                    outlined = !showStop && (composer.isBlank() || state.startingRun),
                                    danger = showStop,
                                    size = 38.dp,
                                    onClick = {
                                        if (showStop) {
                                            vm.stopRun(activeRun.runId)
                                        } else if (!state.startingRun) {
                                            val text = composer.trim()
                                            if (text.isNotEmpty()) {
                                                if (activeRun.isRunning) {
                                                    vm.sendRunMessage(activeRun.runId, text)
                                                } else {
                                                    vm.startRun(
                                                        goal = text,
                                                        mode = codingMode,
                                                        provider = state.modelsCatalog.effectiveProvider,
                                                        model = state.modelsCatalog.effectiveModel,
                                                        effort = effort,
                                                    )
                                                }
                                                composer = ""
                                            }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        // 4. SLIDE-OVER SESSIONS SIDEBAR DRAWER (dedicated to Sessions + compact tools)
        if (sidebarOpen) {
            val baseSessions = if (sidebarAllSessions || selectedProject == null) state.runs else projectRuns
            val filteredSessions = baseSessions.filter { run ->
                val q = sidebarSearch.trim()
                q.isEmpty() ||
                    run.goal.contains(q, ignoreCase = true) ||
                    (run.project ?: "").contains(q, ignoreCase = true) ||
                    (run.projectPath ?: "").contains(q, ignoreCase = true)
            }
            val activeSessions = filteredSessions.filter { it.isRunning || it.needsInput }
            val recentSessions = filteredSessions.filterNot { it.isRunning || it.needsInput }

            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding(),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(0.84f)
                        .background(s.surfaceContainerLowest)
                        .border(1.dp, s.outlineVariant)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            StitchCharacterAvatar(
                                label = coderName,
                                accentHex = coderColor,
                                shapeName = coderShape,
                                imageUrl = coderImageUrl,
                                size = 34.dp,
                            )
                            Column {
                                Text("Sessions", style = MaterialTheme.typography.titleMedium, color = s.onSurface)
                                Text("${state.runs.size} total", style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                            }
                        }
                        StitchCircleIconButton(icon = Icons.Default.Close, contentDescription = "Close", onClick = { sidebarOpen = false }, size = 34.dp)
                    }

                    // Primary New Session CTA (returns to Coding Home)
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                vm.closeRun()
                                sidebarOpen = false
                            },
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                        ) {
                            Icon(Icons.Default.Edit, contentDescription = null, tint = s.primary, modifier = Modifier.size(15.dp))
                            Spacer(Modifier.width(7.dp))
                            Text("New session", style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                        }
                    }

                    // Search Sessions input
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = s.surfaceContainerLow,
                        border = BorderStroke(1.dp, s.outlineVariant),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(Icons.Default.Search, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(15.dp))
                            Box(modifier = Modifier.weight(1f)) {
                                if (sidebarSearch.isEmpty()) {
                                    Text("Search sessions…", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                                }
                                BasicTextField(
                                    value = sidebarSearch,
                                    onValueChange = { sidebarSearch = it },
                                    textStyle = MaterialTheme.typography.bodySmall.copy(color = s.onSurface),
                                    cursorBrush = SolidColor(s.primary),
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                            if (sidebarSearch.isNotEmpty()) {
                                Icon(
                                    Icons.Default.Close,
                                    contentDescription = "Clear search",
                                    tint = s.onSurfaceVariant,
                                    modifier = Modifier
                                        .size(15.dp)
                                        .clickable { sidebarSearch = "" },
                                )
                            }
                        }
                    }

                    // Scope toggle: All sessions vs Selected project
                    if (selectedProject != null) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(s.surfaceContainerLow)
                                .border(1.dp, s.outlineVariant, RoundedCornerShape(10.dp))
                                .padding(3.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            listOf(
                                true to "All (${state.runs.size})",
                                false to "${selectedProject.name.take(14)} (${projectRuns.size})",
                            ).forEach { (isAll, label) ->
                                val selectedTab = sidebarAllSessions == isAll
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(7.dp))
                                        .background(if (selectedTab) s.surfaceContainerLowest else Color.Transparent)
                                        .clickable { sidebarAllSessions = isAll }
                                        .padding(vertical = 6.dp, horizontal = 8.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = label,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (selectedTab) s.onSurface else s.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }

                    // Dedicated Scrollable Sessions List filling the sidebar
                    if (filteredSessions.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth(),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (sidebarSearch.isNotBlank()) "No matching sessions." else "No sessions yet. Start a coding task to see it here.",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                            )
                        }
                    } else {
                        LazyColumn(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            if (activeSessions.isNotEmpty()) {
                                item(key = "sb_grp_active") {
                                    Text(
                                        text = "ACTIVE",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                                        color = s.primary,
                                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
                                    )
                                }
                                items(activeSessions, key = { "sb_act_${it.runId}" }) { run ->
                                    SidebarSessionRow(
                                        run = run,
                                        selected = run.runId == activeRun?.runId,
                                        onOpen = { openSession(run) },
                                        onDelete = { runToDelete = run },
                                    )
                                }
                            }
                            if (recentSessions.isNotEmpty()) {
                                item(key = "sb_grp_recent") {
                                    Text(
                                        text = "RECENT",
                                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                                        color = s.onSurfaceVariant,
                                        modifier = Modifier.padding(
                                            start = 4.dp,
                                            end = 4.dp,
                                            top = if (activeSessions.isNotEmpty()) 8.dp else 2.dp,
                                            bottom = 2.dp,
                                        ),
                                    )
                                }
                                items(recentSessions, key = { "sb_rec_${it.runId}" }) { run ->
                                    SidebarSessionRow(
                                        run = run,
                                        selected = run.runId == activeRun?.runId,
                                        onOpen = { openSession(run) },
                                        onDelete = { runToDelete = run },
                                    )
                                }
                            }
                        }
                    }

                    // Compact Workspace Tools anchored cleanly at the bottom of the drawer
                    HorizontalDivider(color = s.outlineVariant)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            SidebarTile(Icons.Default.FolderOpen, "Files", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openFilesExplorer()
                            }
                            SidebarTile(Icons.Default.Commit, "Git diff", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openFilesExplorer()
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            SidebarTile(Icons.Default.Language, "Browser", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openServerBrowser()
                            }
                            SidebarTile(Icons.Default.Schedule, "Cron", Modifier.weight(1f)) {
                                sidebarOpen = false
                                vm.openSchedules()
                            }
                        }
                    }
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .background(Color.Black.copy(alpha = 0.45f))
                        .clickable { sidebarOpen = false },
                )
            }
        }
    }

    if (showCheckpoints && activeRun != null) {
        AlertDialog(
            onDismissRequest = { showCheckpoints = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Git Checkpoints", color = s.onSurface) },
            text = {
                if (state.activeCheckpoints.isEmpty()) {
                    Text("No checkpoints recorded for this run yet.", color = s.onSurfaceVariant)
                } else {
                    Column(
                        modifier = Modifier.verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        state.activeCheckpoints.forEach { cp ->
                            StitchCard(modifier = Modifier.fillMaxWidth(), containerColor = s.surfaceContainerLow) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(cp.label.ifBlank { cp.id }, style = MaterialTheme.typography.titleSmall, color = s.onSurface)
                                        Text(cp.ref.ifBlank { cp.createdAt }, style = MaterialTheme.typography.labelSmall, color = s.onSurfaceVariant)
                                    }
                                    TextButton(onClick = {
                                        vm.restoreCheckpoint(activeRun.runId, cp.id)
                                        showCheckpoints = false
                                    }) { Text("Restore", color = s.primary) }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showCheckpoints = false }) { Text("Close", color = s.onSurfaceVariant) } },
        )
    }

    if (showCreateProjectDialog) {
        AddProjectDialog(
            browseState = state.browseState,
            browseLoading = state.browseLoading,
            onBrowse = { vm.loadBrowseDirectory(it) },
            onRegisterLocalFolder = { path, name -> vm.registerLocalProjectFolder(path, name) },
            onCreateNewProject = { name -> vm.createProject(name) },
            onDismiss = { showCreateProjectDialog = false },
        )
    }

    val deletingProject = projectToDelete
    if (deletingProject != null) {
        DeleteProjectDialog(
            project = deletingProject,
            onDelete = { deleteFiles -> vm.deleteProject(deletingProject, deleteFiles) },
            onDismiss = { projectToDelete = null },
        )
    }

    val deletingRun = runToDelete
    if (deletingRun != null) {
        AlertDialog(
            onDismissRequest = { runToDelete = null },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Delete coding session?", color = s.onSurface) },
            text = {
                Text(
                    text = deletingRun.goal.ifBlank { "This session" }.take(120),
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.deleteRun(deletingRun.runId)
                    runToDelete = null
                }) { Text("Delete", color = s.error) }
            },
            dismissButton = { TextButton(onClick = { runToDelete = null }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showRunFoldersDialog && activeRun != null) {
        RunFoldersDialog(
            taggedFolders = activeRun.taggedFolders,
            writableFolders = activeRun.writableFolders,
            browseState = state.browseState,
            browseLoading = state.browseLoading,
            onBrowse = { vm.loadBrowseDirectory(it) },
            onAddFolder = { vm.addRunFolder(activeRun.runId, it) },
            onSetWritable = { path, writable -> vm.setRunFolderWritable(activeRun.runId, path, writable) },
            onRemoveFolder = { vm.removeRunFolder(activeRun.runId, it) },
            onDismiss = { showRunFoldersDialog = false },
        )
    }

    if (showTagFolderDialog) {
        var folderInput by remember { mutableStateOf(state.selectedProjectPath) }
        AlertDialog(
            onDismissRequest = { showTagFolderDialog = false },
            containerColor = s.surfaceContainerLowest,
            title = { Text("Tag folder in prompt", color = s.onSurface) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    state.projects.forEach { proj ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (folderInput == proj.path) s.secondaryContainer else s.surfaceContainerLow)
                                .clickable { folderInput = proj.path }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(proj.name, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
                                Text(proj.path, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = s.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    StitchInputField(
                        value = folderInput,
                        onValueChange = { folderInput = it },
                        label = "Folder path",
                        placeholder = "apps/android-native",
                        mono = true,
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = folderInput.isNotBlank(),
                    onClick = {
                        val tag = " [folder: ${folderInput.trim()}] "
                        composer = if (composer.isBlank()) tag.trimStart() else "$composer$tag"
                        showTagFolderDialog = false
                    },
                ) { Text("Insert tag", color = s.primary) }
            },
            dismissButton = { TextButton(onClick = { showTagFolderDialog = false }) { Text("Cancel", color = s.onSurfaceVariant) } },
        )
    }

    if (showModelPicker) {
        ModelPickerDialog(
            title = "Switch AI Model",
            catalog = state.modelsCatalog,
            currentProvider = state.modelsCatalog.effectiveProvider,
            currentModel = state.modelsCatalog.effectiveModel,
            onRefresh = { vm.refreshModels(forceRefresh = true) },
            onSelect = { provider, model -> vm.selectWorkspaceModel(provider, model) },
            onDismiss = { showModelPicker = false },
        )
    }
}

private data class ParsedCodingStream(
    val chatItems: List<CodingChatItem>,
    val activityEvents: List<RunEvent>,
)

private fun buildCodingStream(run: Run?, events: List<RunEvent>): ParsedCodingStream {
    if (run == null) return ParsedCodingStream(emptyList(), emptyList())
    val chat = mutableListOf<CodingChatItem>()
    val activity = mutableListOf<RunEvent>()

    if (run.goal.isNotBlank()) {
        chat.add(
            CodingChatItem.UserBubble(
                key = "goal_${run.runId}",
                text = run.goal,
                time = formatShortTime(run.startedAt),
            ),
        )
    }

    for (ev in events) {
        val text = ev.text.trim()
        if (text.isEmpty()) continue
        val typedType = ev.typed?.get("type")?.jsonPrimitive?.contentOrNull?.lowercase().orEmpty()
        val rawKind = ev.t.trim().lowercase()

        when {
            typedType == "reasoning" || typedType == "thought_summary" || rawKind == "reasoning" || rawKind == "thought" -> {
                // Already collected into the expandable "Reasoned" pill
            }
            rawKind == "user" || rawKind == "user_message" || rawKind == "steer" || typedType == "user_message" -> {
                if (text != run.goal.trim()) {
                    chat.add(CodingChatItem.UserBubble(key = "u_${ev.i}", text = text, time = ""))
                }
            }
            rawKind == "assistant" || rawKind == "message" || rawKind == "reply" || rawKind == "text" ||
                rawKind == "final" || rawKind == "answer" || rawKind == "chat" ||
                typedType == "assistant_message" || typedType == "message" || typedType == "chat_reply" -> {
                chat.add(CodingChatItem.AgentBubble(key = "a_${ev.i}", text = text, time = ""))
            }
            rawKind == "system" || rawKind == "info" -> {
                if (text.length <= 160) {
                    chat.add(CodingChatItem.SystemPill(key = "s_${ev.i}", text = text))
                } else {
                    activity.add(ev)
                }
            }
            else -> {
                activity.add(ev)
            }
        }
    }

    // Final verified report bubble (always shown cleanly as an Agent chat reply with changed files & verification)
    val report = run.report
    if (report != null && (report.summary.isNotBlank() || report.filesChanged.isNotEmpty() || report.verification.isNotEmpty())) {
        chat.add(
            CodingChatItem.AgentBubble(
                key = "report_${run.runId}",
                text = report.summary.ifBlank { "Task completed." },
                time = "",
                filesChanged = report.filesChanged,
                verification = report.verification,
                blockers = report.blockers.orEmpty(),
                files = run.files,
                badge = "Verified",
            ),
        )
    } else if (!run.isRunning && chat.none { it is CodingChatItem.AgentBubble } && activity.isNotEmpty()) {
        // Fallback so completed runs without an explicit assistant/report event still show a clean summary reply
        val lastText = activity.last().text.trim()
        if (lastText.isNotEmpty()) {
            chat.add(
                CodingChatItem.AgentBubble(
                    key = "fallback_${run.runId}",
                    text = lastText,
                    time = "",
                    files = run.files,
                ),
            )
        }
    }

    return ParsedCodingStream(chatItems = chat, activityEvents = activity)
}

@Composable
private fun CodingFloatingPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val s = LocalStitchPalette.current
    Surface(
        shape = CircleShape,
        color = if (selected) s.primary else s.surfaceContainerLowest.copy(alpha = 0.92f),
        border = BorderStroke(1.dp, if (selected) s.primary else s.outlineVariant),
        shadowElevation = 3.dp,
        modifier = Modifier.clickable(onClick = onClick),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp),
            color = if (selected) s.onPrimary else s.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
        )
    }
}

@Composable
private fun SidebarSessionRow(
    run: Run,
    selected: Boolean,
    onOpen: () -> Unit,
    onDelete: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val statusDotColor = when {
        run.needsInput -> s.warning
        run.isRunning -> s.primary
        run.status == "failed" -> s.error
        else -> s.onSurfaceVariant.copy(alpha = 0.55f)
    }
    val statusLabel = when {
        run.needsInput -> "Needs you"
        run.isRunning -> "Running"
        run.status == "completed" -> "Done"
        run.status == "failed" -> "Failed"
        else -> run.status.replaceFirstChar { it.uppercase() }
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) s.secondaryContainer else s.surfaceContainerLow)
            .border(
                width = 1.dp,
                color = if (selected) s.primary.copy(alpha = 0.35f) else Color.Transparent,
                shape = RoundedCornerShape(12.dp),
            )
            .clickable(onClick = onOpen)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Box(
            modifier = Modifier
                .size(7.dp)
                .clip(CircleShape)
                .background(statusDotColor),
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = run.goal.ifBlank { "Untitled session" },
                style = MaterialTheme.typography.labelMedium,
                color = if (selected) s.onSecondaryContainer else s.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "${run.project ?: "workspace"} • $statusLabel",
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                color = if (run.needsInput) s.warning else if (run.isRunning) s.primary else s.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(
            onClick = onDelete,
            modifier = Modifier.size(28.dp),
        ) {
            Icon(
                Icons.Default.DeleteOutline,
                contentDescription = "Delete session",
                tint = s.onSurfaceVariant,
                modifier = Modifier.size(16.dp),
            )
        }
    }
}

@Composable
private fun SidebarTile(icon: ImageVector, label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val s = LocalStitchPalette.current
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(s.surfaceContainerLow)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(icon, contentDescription = null, tint = s.primary, modifier = Modifier.size(17.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = s.onSurface)
    }
}
