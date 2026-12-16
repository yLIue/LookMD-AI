package dev.lookmd.storage

import java.io.File
import java.io.IOException
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.BasicFileAttributes

class InternalWorkspace(private val root: File, private val project: String? = null) : Workspace {
    init {
        if (project != null) require('/' !in checked(project))
    }

    // Android may alias /data/user/0 to /data/data above filesDir. Inspect only
    // the managed directory and its descendants, including dangling links.
    private fun file(path: String): File {
        var target = root.withoutLink()
        if (project != null) target = File(target, project).withoutLink()
        if (path.isNotEmpty()) {
            for (part in checked(path, git = true).split('/')) {
                target = File(target, part).withoutLink()
            }
        }
        return target
    }

    private fun File.withoutLink(): File {
        require(!Files.isSymbolicLink(toPath())) { "项目路径包含符号链接，已停止访问：$name" }
        return this
    }

    override fun stat(path: String) = file(path).takeIf { it.exists() }?.let {
        Entry(it.name, it.isDirectory, it.length(), it.lastModified(), it.canWrite(), it.canExecute())
    }

    override fun list(path: String) = file(path).list()?.map { requireEntry(path.child(it)) }
        ?: error("无法读取目录")

    override fun create(path: String, directory: Boolean) {
        val target = file(path).toPath()
        if (directory) Files.createDirectory(target) else Files.createFile(target)
    }

    override fun read(path: String) = file(path).readBytes()

    override fun write(path: String, bytes: ByteArray) {
        val target = file(path)
        val temp = File.createTempFile(".lookmd", ".tmp", target.parentFile)
        try {
            temp.outputStream().use {
                it.write(bytes)
                it.fd.sync()
            }
            if (target.canExecute()) temp.setExecutable(true)
            Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE)
        } finally {
            temp.delete()
        }
    }

    override fun move(from: String, to: String) {
        Files.move(file(from).toPath(), file(to).toPath())
    }

    override fun delete(path: String) {
        // Do not follow links discovered deeper in a directory being removed.
        Files.walkFileTree(file(path).toPath(), object : SimpleFileVisitor<Path>() {
            override fun visitFile(file: Path, attrs: BasicFileAttributes): FileVisitResult {
                Files.delete(file)
                return FileVisitResult.CONTINUE
            }

            override fun postVisitDirectory(dir: Path, exc: IOException?): FileVisitResult {
                if (exc != null) throw exc
                Files.delete(dir)
                return FileVisitResult.CONTINUE
            }
        })
    }
}
