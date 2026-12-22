package dev.agentgitu.mobile.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.agentgitu.mobile.data.model.BrowseResponse
import dev.agentgitu.mobile.data.model.Project
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette

@Composable
fun AddProjectDialog(
    browseState: BrowseResponse?,
    browseLoading: Boolean,
    onBrowse: (String) -> Unit,
    onRegisterLocalFolder: (path: String, name: String?) -> Unit,
    onCreateNewProject: (name: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var tab by remember { mutableStateOf("local") } // "local" | "new"
    var localPath by remember { mutableStateOf(browseState?.path.orEmpty()) }
    var displayName by remember { mutableStateOf("") }
    var newProjectName by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        onBrowse(localPath)
    }
    LaunchedEffect(browseState?.path) {
        val current = browseState?.path.orEmpty()
        if (current.isNotBlank()) {
            localPath = current
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Add project", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 430.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Surface(
                        shape = CircleShape,
                        color = if (tab == "local") s.primary else s.surfaceContainerLow,
                        modifier = Modifier
                            .weight(1f)
                            .clickable { tab = "local" },
                    ) {
                        Text(
                            text = "Local folder",
                            color = if (tab == "local") s.onPrimary else s.onSurface,
                            style = MaterialTheme.typography.labelMedium,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                    Surface(
                        shape = CircleShape,
                        color = if (tab == "new") s.primary else s.surfaceContainerLow,
                        modifier = Modifier
                            .weight(1f)
                            .clickable { tab = "new" },
                    ) {
                        Text(
                            text = "New project",
                            color = if (tab == "new") s.onPrimary else s.onSurface,
                            style = MaterialTheme.typography.labelMedium,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }

                if (tab == "new") {
                    Text(
                        text = "Creates an isolated folder inside your server Projects directory.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    StitchInputField(
                        value = newProjectName,
                        onValueChange = { newProjectName = it },
                        label = "Project name",
                        placeholder = "my-mobile-app",
                        mono = true,
                    )
                } else {
                    Text(
                        text = "Register an existing folder on the host machine without copying or deleting its files.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        Box(modifier = Modifier.weight(1f)) {
                            StitchInputField(
                                value = localPath,
                                onValueChange = { localPath = it },
                                label = "Folder path",
                                placeholder = "C:\\Users\\...\\my-repo",
                                mono = true,
                            )
                        }
                        StitchSecondaryButton(
                            text = "Go",
                            onClick = { onBrowse(localPath.trim()) },
                        )
                    }
                    StitchInputField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = "Display name (optional)",
                        placeholder = "Defaults to folder name",
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val currentLabel = browseState?.path?.ifBlank { "Roots / Drives" } ?: "Loading…"
                        Text(
                            text = currentLabel,
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                            color = s.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (browseState != null && !browseState.atRoot) {
                                TextButton(onClick = { onBrowse(browseState.parent) }) {
                                    Text("Up", color = s.primary)
                                }
                            }
                            TextButton(onClick = { onBrowse("") }) {
                                Text("Roots", color = s.onSurfaceVariant)
                            }
                        }
                    }

                    if (browseLoading) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                            .heightIn(max = 180.dp)
                            .verticalScroll(rememberScrollState())
                            .clip(RoundedCornerShape(10.dp))
                            .border(1.dp, s.outlineVariant, RoundedCornerShape(10.dp))
                            .background(s.surfaceContainerLow)
                            .padding(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        val dirs = browseState?.dirs.orEmpty()
                        if (dirs.isEmpty()) {
                            Text(
                                text = if (browseLoading) "Browsing…" else "No subfolders here.",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                                modifier = Modifier.padding(8.dp),
                            )
                        } else {
                            dirs.forEach { dir ->
                                val label = dir.replace('\\', '/').trimEnd('/').substringAfterLast('/').ifBlank { dir }
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            localPath = dir
                                            onBrowse(dir)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                                    Text(
                                        text = label,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurface,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            if (tab == "new") {
                TextButton(
                    enabled = newProjectName.isNotBlank(),
                    onClick = {
                        onCreateNewProject(newProjectName)
                        onDismiss()
                    },
                ) { Text("Create", color = s.primary) }
            } else {
                TextButton(
                    enabled = localPath.isNotBlank(),
                    onClick = {
                        onRegisterLocalFolder(localPath.trim(), displayName.trim().takeIf { it.isNotBlank() })
                        onDismiss()
                    },
                ) { Text("Add folder", color = s.primary) }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) } },
    )
}

@Composable
fun DeleteProjectDialog(
    project: Project,
    onDelete: (deleteFiles: Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var deleteFiles by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Remove \"${project.name}\"?", color = s.onSurface) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = if (project.external) {
                        "This removes the local folder registration from Agent Gitu. Your original files at \"${project.path}\" will stay untouched on disk."
                    } else {
                        "Remove this project from the workspace list, and optionally delete its managed directory from disk."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                if (!project.external) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(s.surfaceContainerLow)
                            .clickable { deleteFiles = !deleteFiles }
                            .padding(8.dp),
                    ) {
                        Checkbox(checked = deleteFiles, onCheckedChange = { deleteFiles = it })
                        Text(
                            text = "Also delete files on disk",
                            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                            color = s.error,
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                onDelete(!project.external && deleteFiles)
                onDismiss()
            }) {
                Text(
                    text = if (!project.external && deleteFiles) "Delete permanently" else "Remove",
                    color = s.error,
                )
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) } },
    )
}

@Composable
fun RunFoldersDialog(
    taggedFolders: List<String>,
    writableFolders: List<String>,
    browseState: BrowseResponse?,
    browseLoading: Boolean,
    onBrowse: (String) -> Unit,
    onAddFolder: (String) -> Unit,
    onSetWritable: (path: String, writable: Boolean) -> Unit,
    onRemoveFolder: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    var folderInput by remember { mutableStateOf(browseState?.path.orEmpty()) }
    LaunchedEffect(Unit) { onBrowse(folderInput) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Run folder access", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 420.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Folders attached to this run are readable by the coding agent. Grant write access only where intended.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                if (taggedFolders.isEmpty()) {
                    Text("No extra folders attached yet.", style = MaterialTheme.typography.bodySmall, color = s.onSurfaceVariant)
                } else {
                    taggedFolders.forEach { folder ->
                        val isWritable = writableFolders.any { it.equals(folder, ignoreCase = true) }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = s.surfaceContainerLow,
                            border = BorderStroke(1.dp, s.outlineVariant),
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = folder,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                                    color = s.onSurface,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Switch(checked = isWritable, onCheckedChange = { onSetWritable(folder, it) })
                                        Text(
                                            text = if (isWritable) "Writable" else "Read-only",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (isWritable) s.primary else s.onSurfaceVariant,
                                        )
                                    }
                                    IconButton(onClick = { onRemoveFolder(folder) }) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove folder", tint = s.error)
                                    }
                                }
                            }
                        }
                    }
                }
                StitchInputField(
                    value = folderInput,
                    onValueChange = { folderInput = it },
                    label = "Attach folder path",
                    placeholder = "C:\\path\\to\\folder",
                    mono = true,
                )
                if (browseLoading) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                browseState?.dirs?.take(8)?.forEach { dir ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(s.surfaceContainerLow)
                            .clickable {
                                folderInput = dir
                                onBrowse(dir)
                            }
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(15.dp))
                        Text(dir, style = MaterialTheme.typography.labelSmall, color = s.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = folderInput.isNotBlank(),
                onClick = {
                    onAddFolder(folderInput.trim())
                    folderInput = ""
                },
            ) { Text("Attach folder", color = s.primary) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Done", color = s.onSurfaceVariant) } },
    )
}

/**
 * Project chooser for the Coding landing page. Lets the user pick an existing
 * local folder or cloud folder, add a local folder from the host computer, or
 * create a new cloud folder in the server Projects directory.
 */
@Composable
fun CodingProjectPickerDialog(
    projects: List<Project>,
    selectedProjectPath: String,
    browseState: BrowseResponse?,
    browseLoading: Boolean,
    onBrowse: (String) -> Unit,
    onSelectProject: (String) -> Unit,
    onRegisterLocalFolder: (path: String, name: String?) -> Unit,
    onCreateCloudFolder: (name: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val localFolders = projects.filter { it.external }
    val cloudFolders = projects.filterNot { it.external }
    var tab by remember { mutableStateOf(if (cloudFolders.isEmpty() && localFolders.isNotEmpty()) "local" else "cloud") }
    var localPath by remember { mutableStateOf(browseState?.path.orEmpty()) }
    var displayName by remember { mutableStateOf("") }
    var newCloudName by remember { mutableStateOf("") }

    LaunchedEffect(tab) {
        if (tab == "local" && browseState == null) onBrowse(localPath)
    }
    LaunchedEffect(browseState?.path) {
        val current = browseState?.path.orEmpty()
        if (current.isNotBlank()) localPath = current
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = s.surfaceContainerLowest,
        title = { Text("Choose project", color = s.onSurface) },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 470.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    ProjectPickerTab(
                        label = "Local folder",
                        icon = Icons.Default.FolderOpen,
                        selected = tab == "local",
                        modifier = Modifier.weight(1f),
                        onClick = { tab = "local" },
                    )
                    ProjectPickerTab(
                        label = "Cloud folder",
                        icon = Icons.Default.Cloud,
                        selected = tab == "cloud",
                        modifier = Modifier.weight(1f),
                        onClick = { tab = "cloud" },
                    )
                }

                if (tab == "local") {
                    Text(
                        text = "Choose an existing folder on your computer. Gitu uses it in place without copying its files.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    if (localFolders.isNotEmpty()) {
                        Text("Your local folders", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                        localFolders.forEach { project ->
                            ProjectPickerRow(
                                project = project,
                                selected = project.path == selectedProjectPath,
                                onClick = {
                                    onSelectProject(project.path)
                                    onDismiss()
                                },
                            )
                        }
                    }
                    Text("Add a local folder", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        Box(modifier = Modifier.weight(1f)) {
                            StitchInputField(
                                value = localPath,
                                onValueChange = { localPath = it },
                                label = "Folder path",
                                placeholder = "C:\\Users\\...\\my-repo",
                                mono = true,
                            )
                        }
                        StitchSecondaryButton(
                            text = "Go",
                            onClick = { onBrowse(localPath.trim()) },
                        )
                    }
                    StitchInputField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = "Display name (optional)",
                        placeholder = "Defaults to folder name",
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val currentLabel = browseState?.path?.ifBlank { "Roots / Drives" } ?: "Loading…"
                        Text(
                            text = currentLabel,
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                            color = s.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (browseState != null && !browseState.atRoot) {
                                TextButton(onClick = { onBrowse(browseState.parent) }) {
                                    Text("Up", color = s.primary)
                                }
                            }
                            TextButton(onClick = { onBrowse("") }) {
                                Text("Roots", color = s.onSurfaceVariant)
                            }
                        }
                    }
                    if (browseLoading) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 170.dp)
                            .verticalScroll(rememberScrollState())
                            .clip(RoundedCornerShape(10.dp))
                            .border(1.dp, s.outlineVariant, RoundedCornerShape(10.dp))
                            .background(s.surfaceContainerLow)
                            .padding(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        val dirs = browseState?.dirs.orEmpty()
                        if (dirs.isEmpty()) {
                            Text(
                                text = if (browseLoading) "Browsing…" else "No subfolders here.",
                                style = MaterialTheme.typography.bodySmall,
                                color = s.onSurfaceVariant,
                                modifier = Modifier.padding(8.dp),
                            )
                        } else {
                            dirs.forEach { dir ->
                                val label = dir.replace('\\', '/').trimEnd('/').substringAfterLast('/').ifBlank { dir }
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            localPath = dir
                                            onBrowse(dir)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(Icons.Default.Folder, contentDescription = null, tint = s.primary, modifier = Modifier.size(16.dp))
                                    Text(
                                        text = label,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = s.onSurface,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = s.onSurfaceVariant, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                } else {
                    Text(
                        text = "Cloud folders live on your server in the Agent Gitu Projects directory.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    Text("Your cloud folders", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    if (cloudFolders.isEmpty()) {
                        Text(
                            text = "No cloud folders yet. Create one below.",
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(s.surfaceContainerLow)
                                .padding(10.dp),
                        )
                    } else {
                        cloudFolders.forEach { project ->
                            ProjectPickerRow(
                                project = project,
                                selected = project.path == selectedProjectPath,
                                onClick = {
                                    onSelectProject(project.path)
                                    onDismiss()
                                },
                            )
                        }
                    }
                    Text("Create a cloud folder", style = MaterialTheme.typography.labelMedium, color = s.onSurfaceVariant)
                    StitchInputField(
                        value = newCloudName,
                        onValueChange = { newCloudName = it },
                        label = "Folder name",
                        placeholder = "my-app",
                        mono = true,
                    )
                }
            }
        },
        confirmButton = {
            if (tab == "cloud") {
                TextButton(
                    enabled = newCloudName.isNotBlank(),
                    onClick = {
                        onCreateCloudFolder(newCloudName)
                        onDismiss()
                    },
                ) { Text("Create cloud folder", color = s.primary) }
            } else {
                TextButton(
                    enabled = localPath.isNotBlank(),
                    onClick = {
                        onRegisterLocalFolder(localPath.trim(), displayName.trim().takeIf { it.isNotBlank() })
                        onDismiss()
                    },
                ) { Text("Add local folder", color = s.primary) }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = s.onSurfaceVariant) } },
    )
}

@Composable
private fun ProjectPickerTab(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val s = LocalStitchPalette.current
    Surface(
        shape = CircleShape,
        color = if (selected) s.primary else s.surfaceContainerLow,
        modifier = modifier.clickable(onClick = onClick),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Icon(icon, contentDescription = null, tint = if (selected) s.onPrimary else s.onSurfaceVariant, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(5.dp))
            Text(
                text = label,
                color = if (selected) s.onPrimary else s.onSurface,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun ProjectPickerRow(
    project: Project,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val s = LocalStitchPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) s.secondaryContainer else s.surfaceContainerLow)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            imageVector = if (project.external) Icons.Default.FolderOpen else Icons.Default.Cloud,
            contentDescription = null,
            tint = s.primary,
            modifier = Modifier.size(17.dp),
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(project.name, style = MaterialTheme.typography.labelMedium, color = s.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                text = project.path,
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, fontFamily = FontFamily.Monospace),
                color = s.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (selected) {
            Icon(Icons.Default.Check, contentDescription = "Selected", tint = s.primary, modifier = Modifier.size(17.dp))
        }
    }
}
