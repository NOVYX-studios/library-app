-- Studio -> library. Reads the shapes of a model or part, and changes nothing in the place.
local AssetService, HttpService = game:GetService("AssetService"), game:GetService("HttpService")
local root = game
for _, step in PATH do
	root = root:FindFirstChild(step) or error("Not found: " .. table.concat(PATH, "."))
end
local pieces = root:QueryDescendants("BasePart")
if root:IsA("BasePart") then
	table.insert(pieces, root)
end
local pivot = if root:IsA("PVInstance") then root:GetPivot() else CFrame.identity
local skipped, sent = {}, 0

local function hex(c: Color3): number
	return tonumber(c:ToHex(), 16) :: number
end
local function round(x: number): number
	return math.round(x * 10000) / 10000
end

local function shape(p: BasePart, d)
	if p:IsA("Part") then
		d.shape = p.Shape.Name
		return d.shape ~= "CornerWedge"
	elseif p:IsA("WedgePart") then
		d.shape = "Wedge"
		return true
	elseif not p:IsA("MeshPart") then
		return false
	end
	local mesh = AssetService:CreateEditableMeshAsync(p.MeshContent)
	local size, points, normals, faces, colors = p.MeshSize, {}, {}, {}, {}
	local seen = { v = {}, n = {}, c = {} }
	local function index(kind: string, id: number, add: () -> ()): number
		local known = seen[kind]
		if not known[id] then
			known[id] = add()
		end
		return known[id]
	end
	local count = { v = 0, n = 0 }
	for i, face in mesh:GetFaces() do
		local v, n, c = mesh:GetFaceVertices(face), mesh:GetFaceNormals(face), mesh:GetFaceColors(face)
		for k = 1, 3 do
			table.insert(faces, index("v", v[k], function()
				local at = mesh:GetPosition(v[k])
				for _, x in { at.X / size.X, at.Y / size.Y, at.Z / size.Z } do
					table.insert(points, math.round(x * 1000000) / 1000000)
				end
				count.v += 1
				return count.v - 1
			end))
		end
		for k = 1, 3 do
			table.insert(faces, index("n", n[k] or 0, function()
				local at = if n[k] then mesh:GetNormal(n[k]) else Vector3.yAxis
				for _, x in { at.X, at.Y, at.Z } do
					table.insert(normals, round(x))
				end
				count.n += 1
				return count.n - 1
			end))
		end
		for k = 1, 3 do
			local own = if c[k] then mesh:GetColor(c[k]) else Color3.new(1, 1, 1)
			local seenColor = hex(Color3.new(own.R * p.Color.R, own.G * p.Color.G, own.B * p.Color.B))
			table.insert(faces, index("c", seenColor, function()
				table.insert(colors, seenColor)
				return #colors - 1
			end))
		end
		if i % 1500 == 0 then
			task.wait()
		end
	end
	mesh:Destroy()
	d.shape, d.points, d.normals, d.faces, d.colors = "Mesh", points, normals, faces, colors
	if p.TextureID ~= "" or p:FindFirstChildWhichIsA("SurfaceAppearance") then
		table.insert(skipped, p.Name .. ": its picture (the shape was saved)")
	end
	return true
end

for _, p in pieces do
	local frame = { pivot:ToObjectSpace(p.CFrame):GetComponents() }
	for i, x in frame do
		frame[i] = math.round(x * 1000000) / 1000000
	end
	local d = { name = p.Name, size = { p.Size.X, p.Size.Y, p.Size.Z }, frame = frame, colors = { hex(p.Color) }, material = p.Material.Name, transparency = round(p.Transparency) }
	local ok, fine = pcall(shape, p, d)
	if ok and fine then
		HttpService:PostAsync(URL .. "/piece", HttpService:JSONEncode(d))
		sent += 1
	else
		table.insert(skipped, p.Name .. ": " .. (if ok then p.ClassName .. " is not supported" else tostring(fine)))
	end
end
assert(sent > 0, "No shape could be read. " .. table.concat(skipped, "; "))
return { saved = HttpService:JSONDecode(HttpService:PostAsync(URL .. "/done", "{}")), pieces = sent, skipped = skipped }
