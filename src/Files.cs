using System.IO.Compression;
using Microsoft.AspNetCore.StaticFiles;

namespace GrimsTether;

/// <summary>
/// Everything that touches the shared folders. Clients address a file as
/// (root name, "sub/dir/file.jpg"). Every path is resolved one segment at a
/// time: no "..", no drive letters, no following symlinks/junctions out of the root.
/// Files are served byte-for-byte, so EXIF, dates and other metadata survive.
/// </summary>
public sealed class Files
{
    readonly Config cfg;
    static readonly FileExtensionContentTypeProvider Types = BuildTypes();
    static readonly StringComparison Cmp = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

    public Files(Config cfg) => this.cfg = cfg;

    static FileExtensionContentTypeProvider BuildTypes()
    {
        var p = new FileExtensionContentTypeProvider();
        var m = p.Mappings;
        m[".mkv"] = "video/x-matroska";
        m[".webm"] = "video/webm";
        m[".m4v"] = "video/mp4";
        m[".mov"] = "video/quicktime";
        m[".heic"] = "image/heic";
        m[".heif"] = "image/heif";
        m[".avif"] = "image/avif";
        m[".webp"] = "image/webp";
        m[".jxl"] = "image/jxl";
        m[".flac"] = "audio/flac";
        m[".opus"] = "audio/ogg";
        m[".m4a"] = "audio/mp4";
        m[".md"] = "text/markdown";
        m[".srt"] = "text/plain";
        m[".vtt"] = "text/vtt";
        return p;
    }

    public static string Mime(string name) => Types.TryGetContentType(name, out var t) ? t : "application/octet-stream";

    public static string Kind(string name)
    {
        var m = Mime(name);
        if (m.StartsWith("image/")) return "image";
        if (m.StartsWith("video/")) return "video";
        if (m.StartsWith("audio/")) return "audio";
        if (m == "application/pdf") return "pdf";
        if (m.StartsWith("text/") || m is "application/json" or "application/xml") return "text";
        if (m is "application/zip" or "application/x-7z-compressed" or "application/x-rar-compressed" or "application/x-tar" or "application/gzip") return "archive";
        return "file";
    }

    public List<Root> Roots() { lock (Config.Gate) return cfg.Roots.Select(r => new Root { Name = r.Name, Path = r.Path }).ToList(); }

    Root GetRoot(string? name)
    {
        lock (Config.Gate)
            return cfg.Roots.FirstOrDefault(r => string.Equals(r.Name, name, StringComparison.OrdinalIgnoreCase))
                   ?? throw new DirectoryNotFoundException("That shared folder doesn't exist.");
    }

    /// <summary>Clean "a/b/c" form of a client path (no leading/trailing slashes).</summary>
    public static string Norm(string? rel) => string.Join('/', (rel ?? "").Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries));

    public string Resolve(string? rootName, string? rel)
    {
        var root = GetRoot(rootName);
        var basePath = Path.GetFullPath(root.Path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        if (basePath.Length == 0) basePath = Path.DirectorySeparatorChar.ToString();
        var cur = basePath;
        foreach (var seg in Norm(rel).Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            if (seg is "." or ".." || seg.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || (OperatingSystem.IsWindows() && seg.Contains(':')))
                throw new UnauthorizedAccessException("That path isn't allowed.");
            cur = Path.Combine(cur, seg);
            if (File.Exists(cur) || Directory.Exists(cur))
            {
                if ((File.GetAttributes(cur) & FileAttributes.ReparsePoint) != 0)
                    throw new UnauthorizedAccessException("Links and junctions aren't followed.");
            }
        }
        var full = Path.GetFullPath(cur);
        var prefix = basePath.EndsWith(Path.DirectorySeparatorChar) ? basePath : basePath + Path.DirectorySeparatorChar;
        if (!full.Equals(basePath, Cmp) && !full.StartsWith(prefix, Cmp))
            throw new UnauthorizedAccessException("That path is outside the shared folder.");
        return full;
    }

    static bool Skip(FileSystemInfo e) =>
        (e.Attributes & (FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint)) != 0
        || e.Name.StartsWith(".tether-", StringComparison.Ordinal);

    public object List(string? root, string? rel)
    {
        var dir = new DirectoryInfo(Resolve(root, rel));
        if (!dir.Exists) throw new DirectoryNotFoundException("That folder doesn't exist anymore.");
        var items = new List<Entry>();
        foreach (var e in dir.EnumerateFileSystemInfos())
        {
            try
            {
                if (Skip(e)) continue;
                bool isDir = e is DirectoryInfo;
                items.Add(new Entry(
                    e.Name, isDir, isDir ? 0 : ((FileInfo)e).Length,
                    new DateTimeOffset(e.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                    isDir ? "dir" : Kind(e.Name), isDir ? "" : Mime(e.Name)));
            }
            catch { /* unreadable entry: leave it out */ }
        }
        items.Sort((a, b) => a.Dir != b.Dir ? (a.Dir ? -1 : 1) : NaturalCompare(a.Name, b.Name));
        return new { root, path = Norm(rel), items };
    }

    /// <summary>
    /// A few photos/videos to show on a folder's icon: newest first, photos before videos.
    /// Looks in the folder itself, then its sub-folders, and gives up after a fixed number
    /// of entries so a huge folder can't slow the list down.
    /// </summary>
    public List<string> Peek(string? root, string? rel)
    {
        const int want = 2, spares = 2, maxDepth = 3;
        int budget = 4000;
        var found = new List<string>();
        var start = new DirectoryInfo(Resolve(root, rel));
        if (!start.Exists) throw new DirectoryNotFoundException();
        var queue = new Queue<(DirectoryInfo Dir, string Rel, int Depth)>();
        queue.Enqueue((start, Norm(rel), 0));
        while (queue.Count > 0 && found.Count < want && budget > 0)
        {
            var (dir, dirRel, depth) = queue.Dequeue();
            var media = new List<(string Name, bool Image, DateTime When)>();
            var subs = new List<(DirectoryInfo Dir, DateTime When)>();
            try
            {
                foreach (var e in dir.EnumerateFileSystemInfos())
                {
                    if (--budget < 0) break;
                    if (Skip(e)) continue;
                    if (e is DirectoryInfo d) { if (depth < maxDepth) subs.Add((d, d.LastWriteTimeUtc)); continue; }
                    var kind = Kind(e.Name);
                    if (kind is "image" or "video") media.Add((e.Name, kind == "image", e.LastWriteTimeUtc));
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { /* use what we got */ }
            string Sub(string name) => dirRel.Length == 0 ? name : dirRel + "/" + name;
            found.AddRange(media.OrderByDescending(m => m.Image).ThenByDescending(m => m.When)
                .Take(want + spares - found.Count).Select(m => Sub(m.Name)));
            foreach (var s in subs.OrderByDescending(s => s.When)) queue.Enqueue((s.Dir, Sub(s.Dir.Name), depth + 1));
        }
        return found;
    }

    public sealed record Entry(string Name, bool Dir, long Size, long Mtime, string Kind, string Mime);

    /// <summary>Case-insensitive compare where digit runs compare as numbers ("IMG2" before "IMG10").</summary>
    public static int NaturalCompare(string a, string b)
    {
        int i = 0, j = 0;
        while (i < a.Length && j < b.Length)
        {
            if (char.IsDigit(a[i]) && char.IsDigit(b[j]))
            {
                int si = i, sj = j;
                while (i < a.Length && char.IsDigit(a[i])) i++;
                while (j < b.Length && char.IsDigit(b[j])) j++;
                var na = a[si..i].TrimStart('0');
                var nb = b[sj..j].TrimStart('0');
                if (na.Length != nb.Length) return na.Length.CompareTo(nb.Length);
                int c = string.CompareOrdinal(na, nb);
                if (c != 0) return c;
            }
            else
            {
                int c = char.ToLowerInvariant(a[i]).CompareTo(char.ToLowerInvariant(b[j]));
                if (c != 0) return c;
                i++; j++;
            }
        }
        return (a.Length - i).CompareTo(b.Length - j);
    }

    /// <summary>Validates one file or folder name from a client; replaces characters the OS can't store.</summary>
    public static string SafeName(string? name)
    {
        var s = (name ?? "").Trim();
        var bad = Path.GetInvalidFileNameChars();
        s = new string(s.Select(c => bad.Contains(c) || c < 32 || (OperatingSystem.IsWindows() && c == ':') ? '_' : c).ToArray());
        if (OperatingSystem.IsWindows()) s = s.TrimEnd('.', ' ');
        if (s is "" or "." or "..") throw new ArgumentException("That name isn't allowed.");
        if (s.Length > 240) s = s[..240];
        return s;
    }

    public static string Unique(string path)
    {
        if (!File.Exists(path) && !Directory.Exists(path)) return path;
        var dir = Path.GetDirectoryName(path)!;
        var stem = Path.GetFileNameWithoutExtension(path);
        var ext = Path.GetExtension(path);
        for (int i = 1; ; i++)
        {
            var p = Path.Combine(dir, $"{stem} ({i}){ext}");
            if (!File.Exists(p) && !Directory.Exists(p)) return p;
        }
    }

    // ---------------------------------------------------------------- upload

    /// <summary>
    /// Streams a request body into dir/name. <paramref name="name"/> may contain "/" for
    /// folder uploads; sub-folders are created. Never overwrites: clashes get " (1)".
    /// The original modified time is restored so photo apps sort it correctly.
    /// </summary>
    public async Task<string> Upload(string? root, string? dirRel, string? name, long? mtimeMs, Stream body, CancellationToken ct)
    {
        var parts = Norm(name).Split('/', StringSplitOptions.RemoveEmptyEntries).Select(SafeName).ToList();
        if (parts.Count == 0) throw new ArgumentException("Missing file name.");
        var rel = Norm(dirRel);
        for (int i = 0; i < parts.Count - 1; i++)
        {
            rel = rel.Length == 0 ? parts[i] : rel + "/" + parts[i];
            var d = Resolve(root, rel);
            if (File.Exists(d)) throw new IOException($"'{parts[i]}' is a file, not a folder.");
            Directory.CreateDirectory(d);
        }
        var dir = Resolve(root, rel);
        Directory.CreateDirectory(dir);
        var temp = Path.Combine(dir, ".tether-" + Guid.NewGuid().ToString("N") + ".part");
        try
        {
            await using (var fs = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1 << 20, FileOptions.Asynchronous))
                await body.CopyToAsync(fs, 1 << 20, ct);
            var final = Unique(Path.Combine(dir, parts[^1]));
            File.Move(temp, final);
            if (mtimeMs is > 0)
            {
                try { File.SetLastWriteTimeUtc(final, DateTimeOffset.FromUnixTimeMilliseconds(mtimeMs.Value).UtcDateTime); } catch { }
            }
            return Path.GetFileName(final);
        }
        finally
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch { }
        }
    }

    // ---------------------------------------------------------------- folder ops

    public string Mkdir(string? root, string? dirRel, string? name)
    {
        var parent = Resolve(root, dirRel);
        var path = Path.Combine(parent, SafeName(name));
        if (File.Exists(path) || Directory.Exists(path)) throw new IOException("Something with that name already exists.");
        Directory.CreateDirectory(path);
        return Path.GetFileName(path);
    }

    public string Rename(string? root, string? rel, string? newName)
    {
        if (Norm(rel).Length == 0) throw new ArgumentException("Can't rename the shared folder itself.");
        var src = Resolve(root, rel);
        var dst = Path.Combine(Path.GetDirectoryName(src)!, SafeName(newName));
        if (string.Equals(src, dst, StringComparison.Ordinal)) return Path.GetFileName(dst);
        bool caseOnly = string.Equals(src, dst, StringComparison.OrdinalIgnoreCase);
        if (!caseOnly && (File.Exists(dst) || Directory.Exists(dst))) throw new IOException("Something with that name already exists.");
        if (Directory.Exists(src))
        {
            if (caseOnly) { var tmp = src + ".tether-rename"; Directory.Move(src, tmp); Directory.Move(tmp, dst); }
            else Directory.Move(src, dst);
        }
        else if (File.Exists(src)) File.Move(src, dst);
        else throw new FileNotFoundException("That item doesn't exist anymore.");
        return Path.GetFileName(dst);
    }

    /// <summary>Moves items to the Recycle Bin / Trash. Never deletes permanently.</summary>
    public int Trash(string? root, IEnumerable<string> rels)
    {
        int n = 0;
        foreach (var r in rels)
        {
            if (Norm(r).Length == 0) throw new ArgumentException("Can't delete the shared folder itself.");
            var p = Resolve(root, r);
            if (!File.Exists(p) && !Directory.Exists(p)) continue;
            Platform.MoveToTrash(p);
            n++;
        }
        return n;
    }

    // ---------------------------------------------------------------- zip

    /// <summary>Streams a folder as a zip (stored, not recompressed) keeping structure and dates.</summary>
    public void WriteZip(string folder, Stream output)
    {
        using var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true);
        var baseLen = folder.TrimEnd(Path.DirectorySeparatorChar).Length + 1;
        var top = Path.GetFileName(folder.TrimEnd(Path.DirectorySeparatorChar));
        var stack = new Stack<DirectoryInfo>();
        stack.Push(new DirectoryInfo(folder));
        while (stack.Count > 0)
        {
            var d = stack.Pop();
            IEnumerable<FileSystemInfo> entries;
            try { entries = d.EnumerateFileSystemInfos().ToList(); } catch { continue; }
            bool any = false;
            foreach (var e in entries)
            {
                if (Skip(e)) continue;
                any = true;
                if (e is DirectoryInfo sub) { stack.Push(sub); continue; }
                var rel = top + "/" + e.FullName[baseLen..].Replace('\\', '/');
                var entry = zip.CreateEntry(rel, CompressionLevel.NoCompression);
                var t = e.LastWriteTime;
                if (t.Year is >= 1980 and < 2108) entry.LastWriteTime = t;
                try
                {
                    using var src = new FileStream(e.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20);
                    using var dst = entry.Open();
                    src.CopyTo(dst, 1 << 20);
                }
                catch (IOException) { /* locked file: zip keeps an empty entry */ }
                catch (UnauthorizedAccessException) { }
            }
            if (!any && d.FullName.Length > baseLen)
                zip.CreateEntry(top + "/" + d.FullName[baseLen..].Replace('\\', '/') + "/");
        }
    }
}
