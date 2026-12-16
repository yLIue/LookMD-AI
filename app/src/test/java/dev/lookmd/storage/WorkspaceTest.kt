package dev.lookmd.storage

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.nio.file.FileAlreadyExistsException

class WorkspaceTest {
    @get:Rule val temp = TemporaryFolder()

    @Test fun systemPathAliasDoesNotBlockInternalClone() {
        val actual = temp.newFolder("repositories")
        // Exercise distinct absolute and canonical paths even on Windows without link privileges.
        temp.newFolder("alias")
        val root = temp.root.resolve("alias/../repositories")
        val name = "Re-Learning-English-From-Elementary"
        val parent = InternalWorkspace(root)
        assertNull(parent.stat(name))
        parent.create(name, true)
        val tree = InternalWorkspace(root, name)
        tree.create(".git", true)
        tree.create(".git/index.lock", false)
        tree.write(".git/index.lock", "test".toByteArray())
        tree.move(".git/index.lock", ".git/index")
        assertEquals("test", actual.resolve("$name/.git/index").readText())
        tree.delete("")
        assertNull(parent.stat(name))
    }

    @Test fun registeredProjectMustBeOneSafeDirectory() {
        for (name in listOf("", ".", "..", ".git", "../bad", "other/project", "other\\project")) {
            assertThrows(IllegalArgumentException::class.java) { InternalWorkspace(temp.root, name) }
        }
    }

    @Test fun protectProjectRootAndGitMetadata() {
        for (path in listOf("", "/etc", "a//b", "..", "a/../x", "x\\y", ".Git", "a/.git/config", ".git. ")) {
            assertThrows(IllegalArgumentException::class.java) { checked(path) }
        }
        assertEquals(".git/index", checked(".git/index", git = true))
        assertEquals("笔记/第一章.md", checked("笔记/第一章.md"))
    }

    @Test fun roundTripBytesAndRefuseExistingDestination() {
        val tree = InternalWorkspace(temp.newFolder())
        tree.create("笔记", true)
        val file = "笔记/文档.md"
        tree.create(file, false)
        val text = "\uFEFF# 标题\r\n\r\n正文  \r\n"
        tree.write(file, text.toByteArray())
        assertEquals(text, tree.read(file).markdown())
        tree.create("同名.md", false)
        assertThrows(FileAlreadyExistsException::class.java) { tree.move(file, "同名.md") }
        assertEquals(text, tree.read(file).markdown())
        tree.move(file, "新名称.md")
        tree.delete("笔记")
        assertNull(tree.stat("笔记"))
        assertEquals(text, tree.read("新名称.md").markdown())
    }

    @Test fun neverOverwriteMalformedUtf8() {
        assertThrows(IllegalStateException::class.java) { byteArrayOf(-1).markdown() }
    }

    @Test fun restoreOnlyOverwritesThePreviewedVersion() {
        val tree = InternalWorkspace(temp.newFolder())
        val path = "笔记/图片.png"
        val bytes = byteArrayOf(0, -1, 3)
        tree.restoreFile(path, null, bytes)
        assertThrows(IllegalStateException::class.java) { tree.restoreFile(path, null, byteArrayOf()) }
        assertThrows(IllegalStateException::class.java) { tree.restoreFile(path, byteArrayOf(), bytes) }
        assertArrayEquals(bytes, tree.read(path))
        tree.restoreFile(path, bytes, byteArrayOf())
        assertThrows(IllegalStateException::class.java) { tree.restoreFile(path, null, bytes) }
        tree.delete(path)
        assertThrows(IllegalStateException::class.java) { tree.restoreFile(path, byteArrayOf(), bytes) }
        assertNull(tree.stat(path))
        assertThrows(IllegalArgumentException::class.java) { tree.restoreFile(".git/config", null, bytes) }
    }

    @Test fun conflictingSavePreservesExternalFileAndRetryIsSafe() {
        val tree = InternalWorkspace(temp.newFolder())
        val path = "README.md"
        tree.create(path, false)
        assertNull(tree.saveMarkdown(path, "", "第一版"))
        assertNull(tree.saveMarkdown(path, "", "第一版"))
        tree.write(path, "外部改动".toByteArray())
        assertEquals("外部改动", tree.saveMarkdown(path, "第一版", "本地草稿"))
        assertEquals("外部改动", tree.read(path).markdown())
    }
}
